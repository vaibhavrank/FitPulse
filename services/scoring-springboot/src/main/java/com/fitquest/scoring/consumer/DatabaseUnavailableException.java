package com.fitquest.scoring.consumer;

import java.sql.SQLException;
import java.sql.SQLTransientConnectionException;
import org.springframework.dao.DataAccessResourceFailureException;
import org.springframework.transaction.CannotCreateTransactionException;
import org.springframework.transaction.TransactionSystemException;

/**
 * Signals that an event could not be scored because PostgreSQL is unreachable, not because of the
 * event itself.
 *
 * <p>A dedicated type matters: Spring Kafka only switches a record to a different retry schedule
 * when the exception type changes, and the persistence exceptions raised during an outage can also
 * be raised by ordinary failures.
 */
public class DatabaseUnavailableException extends RuntimeException {

    public DatabaseUnavailableException(Throwable cause) {
        super("PostgreSQL is unavailable", cause);
    }

    /** Whether a scoring failure was caused by losing, or failing to get, a database connection. */
    static boolean isOutage(Throwable failure) {
        for (Throwable t = failure; t != null; t = t.getCause()) {
            if (t instanceof CannotCreateTransactionException
                    || t instanceof DataAccessResourceFailureException
                    || t instanceof SQLTransientConnectionException) {
                return true;
            }
            if (t instanceof SQLException sql && isConnectionState(sql.getSQLState())) {
                return true;
            }
            // A failed rollback hides the error that triggered it outside the cause chain.
            if (t instanceof TransactionSystemException tx
                    && tx.getApplicationException() != null
                    && isOutage(tx.getApplicationException())) {
                return true;
            }
        }
        return false;
    }

    /**
     * Connection errors (08), server shutdown or startup (57P) and too many connections (53300).
     */
    private static boolean isConnectionState(String state) {
        return state != null
                && (state.startsWith("08") || state.startsWith("57P") || state.equals("53300"));
    }
}
