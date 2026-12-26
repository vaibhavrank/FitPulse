package com.fitquest.scoring.consumer;

import static org.assertj.core.api.Assertions.assertThat;

import java.sql.SQLException;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.transaction.CannotCreateTransactionException;
import org.springframework.transaction.TransactionSystemException;

class DatabaseUnavailableExceptionTest {

    @ParameterizedTest
    @CsvSource({
        "08001, true", // connection refused
        "08006, true", // connection lost
        "57P01, true", // server shutting down
        "57P03, true", // server starting up
        "53300, true", // too many connections
        "57014, false", // query cancelled
        "42P01, false", // missing table
        "23505, false", // unique violation
        ", false"
    })
    void classifiesBySqlState(String state, boolean outage) {
        RuntimeException failure = new RuntimeException(new SQLException("failed", state));

        assertThat(DatabaseUnavailableException.isOutage(failure)).isEqualTo(outage);
    }

    @Test
    void failureToOpenATransactionIsAnOutage() {
        assertThat(
                        DatabaseUnavailableException.isOutage(
                                new CannotCreateTransactionException("no connection")))
                .isTrue();
    }

    @Test
    void findsTheOutageHiddenByAFailedRollback() {
        TransactionSystemException rollback =
                new TransactionSystemException(
                        "rollback failed", new SQLException("Connection is closed"));
        rollback.initApplicationException(
                new RuntimeException(new SQLException("connection lost", "08006")));

        assertThat(DatabaseUnavailableException.isOutage(rollback)).isTrue();
    }
}
