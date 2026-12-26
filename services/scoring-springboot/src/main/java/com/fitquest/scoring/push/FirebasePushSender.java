package com.fitquest.scoring.push;

import com.google.firebase.messaging.AndroidConfig;
import com.google.firebase.messaging.FirebaseMessaging;
import com.google.firebase.messaging.FirebaseMessagingException;
import com.google.firebase.messaging.MessagingErrorCode;
import com.google.firebase.messaging.MulticastMessage;
import com.google.firebase.messaging.Notification;
import com.google.firebase.messaging.SendResponse;
import java.util.ArrayList;
import java.util.EnumSet;
import java.util.List;
import java.util.Set;

/** Sends alerts through Firebase Cloud Messaging. */
public class FirebasePushSender implements PushSender {

    /** Firebase accepts at most this many tokens in one call. */
    private static final int MAX_TOKENS = 500;

    private static final Set<MessagingErrorCode> TOKEN_IS_DEAD =
            EnumSet.of(MessagingErrorCode.UNREGISTERED, MessagingErrorCode.SENDER_ID_MISMATCH);

    private final FirebaseMessaging messaging;

    public FirebasePushSender(FirebaseMessaging messaging) {
        this.messaging = messaging;
    }

    @Override
    public List<String> send(String title, String body, List<String> tokens) {
        List<String> dead = new ArrayList<>();
        FirebaseMessagingException failure = null;
        int delivered = 0;
        for (int start = 0; start < tokens.size(); start += MAX_TOKENS) {
            List<String> batch = tokens.subList(start, Math.min(start + MAX_TOKENS, tokens.size()));
            List<SendResponse> responses;
            try {
                responses =
                        messaging.sendEachForMulticast(message(title, body, batch)).getResponses();
            } catch (FirebaseMessagingException ex) {
                failure = ex;
                continue;
            }
            for (int i = 0; i < batch.size(); i++) {
                SendResponse response = responses.get(i);
                if (response.isSuccessful()) {
                    delivered++;
                } else if (TOKEN_IS_DEAD.contains(
                        response.getException().getMessagingErrorCode())) {
                    dead.add(batch.get(i));
                } else {
                    failure = response.getException();
                }
            }
        }
        // If anyone received the alert, trying again would show it to them twice.
        if (failure != null && delivered == 0) {
            throw new PushFailedException("Firebase refused the alert", failure);
        }
        return dead;
    }

    private static MulticastMessage message(String title, String body, List<String> tokens) {
        return MulticastMessage.builder()
                .setNotification(Notification.builder().setTitle(title).setBody(body).build())
                .setAndroidConfig(
                        AndroidConfig.builder()
                                .setPriority(AndroidConfig.Priority.HIGH)
                                // A phone that is off for longer should not show old news.
                                .setTtl(NotificationDispatcher.MAX_DELAY.toMillis())
                                .build())
                .addAllTokens(tokens)
                .build();
    }
}
