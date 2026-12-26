package com.fitquest.scoring.push;

import com.fitquest.scoring.repository.NotificationRepository;
import com.fitquest.scoring.repository.NotificationRepository.Kind;
import com.fitquest.scoring.repository.NotificationRepository.Pending;
import com.fitquest.scoring.repository.NotificationRepository.Phone;
import com.fitquest.scoring.service.NotificationService;
import java.time.Duration;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Optional;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;

/** Sends saved alerts, outside the Kafka consumers so that a slow Firebase cannot delay scoring. */
@Component
public class NotificationDispatcher {

    /** Alerts that could not be delivered in this time are dropped. */
    static final Duration MAX_DELAY = Duration.ofHours(6);

    private static final Duration KEEP_SENT = Duration.ofDays(30);

    private static final Logger log = LoggerFactory.getLogger(NotificationDispatcher.class);

    private final NotificationRepository repository;
    private final NotificationService notificationService;
    private final TransactionTemplate transaction;
    private final Optional<PushSender> pushSender;
    private final Duration territoryWait;

    public NotificationDispatcher(
            NotificationRepository repository,
            NotificationService notificationService,
            TransactionTemplate transaction,
            ObjectProvider<PushSender> pushSender,
            @Value("${fitquest.push.territory-wait:10s}") Duration territoryWait) {
        this.repository = repository;
        this.notificationService = notificationService;
        this.transaction = transaction;
        this.pushSender = Optional.ofNullable(pushSender.getIfAvailable());
        this.territoryWait = territoryWait;
        log.info(
                "Push notifications are {}",
                this.pushSender.isPresent() ? "on" : "off: no Firebase service account is set");
    }

    /** Hourly from noon UTC, so that a restart at noon does not skip the day's warnings. */
    @Scheduled(cron = "${fitquest.push.streak-cron:0 0 12-21 * * *}", zone = "UTC")
    void warnAboutStreaks() {
        notificationService.warnAboutStreaks();
    }

    @Scheduled(fixedDelayString = "${fitquest.push.interval:PT5S}")
    void sendWaiting() {
        pushSender.ifPresent(this::sendWaiting);
    }

    private void sendWaiting(PushSender sender) {
        try {
            OffsetDateTime now = OffsetDateTime.now();
            int dropped = repository.deleteUnsentBefore(now.minus(MAX_DELAY));
            if (dropped > 0) {
                log.warn("Dropped {} alerts that could not be sent in time", dropped);
            }
            repository.deleteSentBefore(now.minus(KEEP_SENT));
            while (Boolean.TRUE.equals(transaction.execute(status -> sendNext(sender)))) {
                // Each alert has its own transaction, so a failure repeats only that one.
            }
        } catch (RuntimeException ex) {
            log.warn("Could not send alerts; trying again soon", ex);
        }
    }

    /** Send one alert and return whether there was one. */
    private boolean sendNext(PushSender sender) {
        Optional<Pending> next = repository.lockNext(OffsetDateTime.now().minus(territoryWait));
        if (next.isEmpty()) {
            return false;
        }
        Pending alert = next.get();
        int count = 1;
        if (alert.kind() == Kind.TERRITORY_LOST) {
            count = repository.markAllSent(alert.squadId(), alert.kind());
        } else {
            repository.markSent(alert.id());
        }
        List<Phone> phones = repository.findPhones(alert.squadId());
        if (!phones.isEmpty()) {
            List<String> tokens = phones.stream().map(Phone::token).toList();
            sender.send(phones.getFirst().squadName(), text(alert, count), tokens)
                    .forEach(repository::deletePhone);
            log.info(
                    "Sent alert kind={} squad_id={} phones={}",
                    alert.kind(),
                    alert.squadId(),
                    tokens.size());
        }
        return true;
    }

    private static String text(Pending alert, int count) {
        return switch (alert.kind()) {
            case CHALLENGE_COMPLETED -> "Challenge completed: " + alert.subject();
            case TERRITORY_LOST ->
                    "You lost %s. Go around the area again to take it back."
                            .formatted(count == 1 ? "a territory" : count + " territories");
            case STREAK_AT_RISK ->
                    "Record a workout before midnight UTC to keep your %s-day streak."
                            .formatted(alert.subject());
        };
    }
}
