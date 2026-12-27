package com.fitquest.scoring.push;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.fitquest.scoring.push.PushSender.PushFailedException;
import com.google.firebase.messaging.BatchResponse;
import com.google.firebase.messaging.FirebaseMessaging;
import com.google.firebase.messaging.FirebaseMessagingException;
import com.google.firebase.messaging.MessagingErrorCode;
import com.google.firebase.messaging.SendResponse;
import java.util.Collections;
import java.util.List;
import org.junit.jupiter.api.Test;

class FirebasePushSenderTest {

    private final FirebaseMessaging messaging = mock(FirebaseMessaging.class);
    private final FirebasePushSender sender = new FirebasePushSender(messaging);

    @Test
    void reportsPhonesThatNoLongerHaveTheApp() throws Exception {
        BatchResponse batch =
                batch(
                        List.of(
                                response(null),
                                response(MessagingErrorCode.UNREGISTERED),
                                response(MessagingErrorCode.UNAVAILABLE)));
        when(messaging.sendEachForMulticast(any())).thenReturn(batch);

        assertThat(sender.send("Title", "Body", List.of("a", "b", "c"))).containsExactly("b");
    }

    @Test
    void failsWhenNobodyWasReached() throws Exception {
        BatchResponse batch =
                batch(
                        List.of(
                                response(MessagingErrorCode.UNREGISTERED),
                                response(MessagingErrorCode.UNAVAILABLE)));
        when(messaging.sendEachForMulticast(any())).thenReturn(batch);

        assertThatThrownBy(() -> sender.send("Title", "Body", List.of("a", "b")))
                .isInstanceOf(PushFailedException.class);
    }

    @Test
    void splitsLargeSquadsIntoBatchesOf500() throws Exception {
        BatchResponse batch = batch(Collections.nCopies(500, response(null)));
        when(messaging.sendEachForMulticast(any())).thenReturn(batch);

        sender.send("Title", "Body", Collections.nCopies(1000, "a"));

        verify(messaging, times(2)).sendEachForMulticast(any());
    }

    private static BatchResponse batch(List<SendResponse> responses) {
        BatchResponse batch = mock(BatchResponse.class);
        when(batch.getResponses()).thenReturn(responses);
        return batch;
    }

    private static SendResponse response(MessagingErrorCode error) {
        SendResponse response = mock(SendResponse.class);
        when(response.isSuccessful()).thenReturn(error == null);
        if (error != null) {
            FirebaseMessagingException exception = mock(FirebaseMessagingException.class);
            when(exception.getMessagingErrorCode()).thenReturn(error);
            when(response.getException()).thenReturn(exception);
        }
        return response;
    }
}
