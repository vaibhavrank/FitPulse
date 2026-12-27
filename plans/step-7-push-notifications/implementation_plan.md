# Step 7 Implementation Plan: Push Notifications

## 1. Objective
Members hear about what happens to their squad without opening the app. Part of the [plan for the remaining work](../remaining_work_plan.md).

## 2. Alerts

| Alert | Sent when | At most |
| :--- | :--- | :--- |
| Challenge completed | An activity reaches the target | Once for each challenge |
| Territory lost | Another squad takes areas | One message for all areas lost within about 10 seconds |
| Streak at risk | From 12:00 UTC, if a streak of two or more days has no activity today | Once a day |

- Every member of the squad gets the alert on each phone where they are signed in.
- Nothing is sent about a challenge or territory if the workout ended more than 24 hours ago. A run that syncs a week late does not cause old news.

## 3. Design Decisions
1. **The scoring service sends alerts**, because it knows when these things happen. It learns about members and phones from a new event, `member.updated`, so the services still talk only through Kafka.
2. **`member.updated` holds everything the member has now**, not the change. A repeated or late event can then do no harm.
3. **Alerts are saved with the change that causes them** and sent by a separate job. A failed change sends nothing, and a slow Firebase does not delay scoring.
4. **A phone belongs to the last user who signed in on it.** Signing out removes it, and so does Firebase reporting that the app was uninstalled.
5. **Firebase is optional.** Without a service account key, no alerts are saved or sent. Without `google-services.json`, the app does not ask for permission.

## 4. Known Limits
- Days end at midnight UTC, as streaks do everywhere in FitPulse, so the streak warning comes at a fixed time and not in each member's evening.
- Signing out offline cannot remove the phone. Its alerts continue until someone signs in on it.
- An alert can arrive twice if the service stops between sending it and recording that. If only some phones could be reached, the others do not get it later.
- Members cannot choose which alerts they get in the app. Android's settings can turn all of them off.

## 5. Exit Criteria
- [x] Each alert is sent once, to the right squad's phones, against real Kafka and PostgreSQL.
- [x] Old news from late workouts sends nothing.
- [x] On the full running system, Firebase's own library delivers alerts to a local stand-in for Firebase, and a phone reported as uninstalled is removed.
- [ ] An alert arrives on a real phone. Needs the [Firebase project](../../mobile/README.md#set-up-alerts).
