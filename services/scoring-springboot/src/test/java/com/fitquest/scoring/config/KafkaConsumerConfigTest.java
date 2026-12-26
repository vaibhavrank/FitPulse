package com.fitquest.scoring.config;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;

import java.util.List;
import org.apache.kafka.clients.consumer.ConsumerConfig;
import org.apache.kafka.common.serialization.StringDeserializer;
import org.junit.jupiter.api.Test;
import org.springframework.boot.autoconfigure.kafka.KafkaProperties;
import org.springframework.kafka.config.ConcurrentKafkaListenerContainerFactory;
import org.springframework.kafka.core.ConsumerFactory;
import org.springframework.kafka.core.KafkaTemplate;
import org.springframework.kafka.listener.ContainerProperties;
import org.springframework.kafka.listener.DeadLetterPublishingRecoverer;
import org.springframework.kafka.listener.DefaultErrorHandler;

class KafkaConsumerConfigTest {

    private final KafkaConsumerConfig config = new KafkaConsumerConfig();

    @Test
    void consumerFactoryConfiguresStringDeserializersAndDisablesAutoCommit() {
        KafkaProperties properties = new KafkaProperties();
        properties.setBootstrapServers(List.of("localhost:9092"));
        properties.getConsumer().setGroupId("fitquest-scoring-group");
        properties.getConsumer().setAutoOffsetReset("earliest");

        ConsumerFactory<String, String> factory = config.consumerFactory(properties);

        assertThat(factory.getConfigurationProperties())
                .containsEntry(ConsumerConfig.BOOTSTRAP_SERVERS_CONFIG, List.of("localhost:9092"))
                .containsEntry(ConsumerConfig.GROUP_ID_CONFIG, "fitquest-scoring-group")
                .containsEntry(ConsumerConfig.AUTO_OFFSET_RESET_CONFIG, "earliest")
                .containsEntry(ConsumerConfig.ENABLE_AUTO_COMMIT_CONFIG, false)
                .containsEntry(
                        ConsumerConfig.KEY_DESERIALIZER_CLASS_CONFIG, StringDeserializer.class)
                .containsEntry(
                        ConsumerConfig.VALUE_DESERIALIZER_CLASS_CONFIG, StringDeserializer.class);
    }

    @Test
    @SuppressWarnings("unchecked")
    void listenerContainerFactoryUsesRecordAckModeAndCommonErrorHandler() {
        KafkaProperties properties = new KafkaProperties();
        ConsumerFactory<String, String> consumerFactory = config.consumerFactory(properties);
        KafkaTemplate<String, String> kafkaTemplate = mock(KafkaTemplate.class);
        DeadLetterPublishingRecoverer recoverer =
                config.deadLetterPublishingRecoverer(
                        kafkaTemplate,
                        "fitquest.activities.DLT",
                        "fitquest.territories",
                        "fitquest.territories.DLT");
        DefaultErrorHandler errorHandler =
                config.commonErrorHandler(recoverer, 1000L, 2.0, 3, 10000L);

        ConcurrentKafkaListenerContainerFactory<String, String> containerFactory =
                config.kafkaListenerContainerFactory(consumerFactory, errorHandler);

        assertThat(containerFactory.getConsumerFactory()).isSameAs(consumerFactory);
        assertThat(containerFactory.getContainerProperties().getAckMode())
                .isEqualTo(ContainerProperties.AckMode.RECORD);
    }
}
