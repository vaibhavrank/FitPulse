package com.fitquest.scoring.config;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.fitquest.scoring.consumer.DatabaseUnavailableException;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.CompletableFuture;
import org.apache.kafka.clients.consumer.ConsumerRecord;
import org.apache.kafka.clients.producer.ProducerRecord;
import org.apache.kafka.common.TopicPartition;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.mockito.ArgumentCaptor;
import org.springframework.kafka.core.KafkaTemplate;
import org.springframework.kafka.listener.DeadLetterPublishingRecoverer;
import org.springframework.kafka.listener.DefaultErrorHandler;
import org.springframework.kafka.listener.ListenerExecutionFailedException;
import org.springframework.kafka.listener.MessageListenerContainer;
import org.springframework.kafka.support.ExponentialBackOffWithMaxRetries;
import org.springframework.kafka.support.SendResult;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.util.backoff.BackOffExecution;

class KafkaErrorHandlingConfigTest {

    private final KafkaConsumerConfig config = new KafkaConsumerConfig();

    @Test
    @SuppressWarnings("unchecked")
    void errorHandlerConfiguresExponentialBackOffOf1s2s4sAnd3Retries() {
        KafkaTemplate<String, String> kafkaTemplate = mock(KafkaTemplate.class);
        DeadLetterPublishingRecoverer recoverer =
                config.deadLetterPublishingRecoverer(
                        kafkaTemplate,
                        "fitquest.activities.DLT",
                        "fitquest.territories",
                        "fitquest.territories.DLT");
        DefaultErrorHandler errorHandler =
                config.commonErrorHandler(recoverer, 1000L, 2.0, 3, 10000L);

        Object failureTracker = ReflectionTestUtils.getField(errorHandler, "failureTracker");
        assertThat(failureTracker).isNotNull();
        Object backOff = ReflectionTestUtils.getField(failureTracker, "backOff");
        assertThat(backOff).isInstanceOf(ExponentialBackOffWithMaxRetries.class);

        ExponentialBackOffWithMaxRetries exp = (ExponentialBackOffWithMaxRetries) backOff;
        assertThat(exp.getInitialInterval()).isEqualTo(1000L);
        assertThat(exp.getMultiplier()).isEqualTo(2.0);
        assertThat(exp.getMaxRetries()).isEqualTo(3);

        BackOffExecution execution = exp.start();
        assertThat(execution.nextBackOff()).isEqualTo(1000L);
        assertThat(execution.nextBackOff()).isEqualTo(2000L);
        assertThat(execution.nextBackOff()).isEqualTo(4000L);
        assertThat(execution.nextBackOff()).isEqualTo(BackOffExecution.STOP);
    }

    @ParameterizedTest
    @ValueSource(ints = {0, 1, 2})
    @SuppressWarnings("unchecked")
    void recovererRoutesAllSourcePartitionsToDltPartitionZero(int sourcePartition) {
        KafkaTemplate<String, String> kafkaTemplate = mock(KafkaTemplate.class);
        SendResult<String, String> sendResult = mock(SendResult.class);
        when(kafkaTemplate.send(any(ProducerRecord.class)))
                .thenReturn(CompletableFuture.completedFuture(sendResult));

        DeadLetterPublishingRecoverer recoverer =
                config.deadLetterPublishingRecoverer(
                        kafkaTemplate,
                        "fitquest.activities.DLT",
                        "fitquest.territories",
                        "fitquest.territories.DLT");

        ConsumerRecord<String, String> record =
                new ConsumerRecord<>(
                        "fitquest.activities", sourcePartition, 42L, "squad-1", "{bad");
        record.headers().add("trace_id", "trace-123".getBytes(StandardCharsets.UTF_8));
        record.headers().add("event_id", "evt-456".getBytes(StandardCharsets.UTF_8));

        recoverer.accept(record, new IllegalArgumentException("bad json"));

        ArgumentCaptor<ProducerRecord<String, String>> captor =
                ArgumentCaptor.forClass(ProducerRecord.class);
        verify(kafkaTemplate).send(captor.capture());

        ProducerRecord<String, String> sent = captor.getValue();
        assertThat(sent.topic()).isEqualTo("fitquest.activities.DLT");
        assertThat(sent.partition()).isZero();
        assertThat(sent.key()).isEqualTo("squad-1");
        assertThat(sent.value()).isEqualTo("{bad");
        assertThat(
                        new String(
                                sent.headers().lastHeader("trace_id").value(),
                                StandardCharsets.UTF_8))
                .isEqualTo("trace-123");
        assertThat(
                        new String(
                                sent.headers().lastHeader("event_id").value(),
                                StandardCharsets.UTF_8))
                .isEqualTo("evt-456");
    }

    @Test
    @SuppressWarnings("unchecked")
    void illegalArgumentExceptionIsNotRetriedAndRoutesImmediatelyToDlt() {
        KafkaTemplate<String, String> kafkaTemplate = mock(KafkaTemplate.class);
        SendResult<String, String> sendResult = mock(SendResult.class);
        when(kafkaTemplate.send(any(ProducerRecord.class)))
                .thenReturn(CompletableFuture.completedFuture(sendResult));

        DeadLetterPublishingRecoverer recoverer =
                config.deadLetterPublishingRecoverer(
                        kafkaTemplate,
                        "fitquest.activities.DLT",
                        "fitquest.territories",
                        "fitquest.territories.DLT");
        DefaultErrorHandler errorHandler =
                config.commonErrorHandler(recoverer, 1000L, 2.0, 3, 10000L);

        ConsumerRecord<String, String> record =
                new ConsumerRecord<>("fitquest.activities", 1, 7L, "squad-1", "{invalid");
        MessageListenerContainer container = mock(MessageListenerContainer.class);
        org.apache.kafka.clients.consumer.Consumer<?, ?> consumer =
                mock(org.apache.kafka.clients.consumer.Consumer.class);

        boolean handled =
                errorHandler.handleOne(
                        new IllegalArgumentException("Invalid JSON"), record, consumer, container);

        assertThat(handled).isTrue();
        ArgumentCaptor<ProducerRecord<String, String>> captor =
                ArgumentCaptor.forClass(ProducerRecord.class);
        verify(kafkaTemplate, times(1)).send(captor.capture());
        assertThat(new TopicPartition(captor.getValue().topic(), captor.getValue().partition()))
                .isEqualTo(new TopicPartition("fitquest.activities.DLT", 0));
    }

    @Test
    @SuppressWarnings("unchecked")
    void outageIsRetriedPastTheLimitAndThenOrdinaryFailuresGetAFreshLimit() {
        KafkaTemplate<String, String> kafkaTemplate = mock(KafkaTemplate.class);
        when(kafkaTemplate.send(any(ProducerRecord.class)))
                .thenReturn(CompletableFuture.completedFuture(mock(SendResult.class)));
        DefaultErrorHandler errorHandler =
                config.commonErrorHandler(
                        config.deadLetterPublishingRecoverer(
                                kafkaTemplate,
                                "fitquest.activities.DLT",
                                "fitquest.territories",
                                "fitquest.territories.DLT"),
                        1L,
                        1.0,
                        3,
                        1L);

        // The outage starts when the record has already used up its ordinary retries.
        for (int i = 0; i < 3; i++) {
            assertThat(handle(errorHandler, new IllegalStateException("bug"))).isFalse();
        }
        for (int i = 0; i < 20; i++) {
            assertThat(handle(errorHandler, new DatabaseUnavailableException(null))).isFalse();
        }
        for (int i = 0; i < 3; i++) {
            assertThat(handle(errorHandler, new IllegalStateException("bug"))).isFalse();
        }
        verify(kafkaTemplate, never()).send(any(ProducerRecord.class));

        assertThat(handle(errorHandler, new IllegalStateException("bug"))).isTrue();
        verify(kafkaTemplate, times(1)).send(any(ProducerRecord.class));
    }

    private boolean handle(DefaultErrorHandler errorHandler, RuntimeException cause) {
        MessageListenerContainer container = mock(MessageListenerContainer.class);
        when(container.isRunning()).thenReturn(true);
        return errorHandler.handleOne(
                new ListenerExecutionFailedException("listener failed", cause),
                new ConsumerRecord<>("fitquest.activities", 1, 7L, "squad-1", "{}"),
                mock(org.apache.kafka.clients.consumer.Consumer.class),
                container);
    }
}
