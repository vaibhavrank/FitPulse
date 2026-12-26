package com.fitquest.scoring.push;

import java.util.List;

/** Delivers an alert to phones. */
public interface PushSender {

    /**
     * Send an alert to every token.
     *
     * @return tokens that no longer belong to an installed app
     * @throws PushFailedException if no phone could be reached and trying again may help
     */
    List<String> send(String title, String body, List<String> tokens);

    /** No phone received the alert because of a temporary or configuration problem. */
    class PushFailedException extends RuntimeException {

        public PushFailedException(String message, Throwable cause) {
            super(message, cause);
        }
    }
}
