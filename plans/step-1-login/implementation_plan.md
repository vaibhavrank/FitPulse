# Step 1 Implementation Plan: Login, Squads and Server-Side XP

## 1. Objective
Stop clients from submitting activities as someone else or choosing their own XP. Part of the [plan for the remaining work](../remaining_work_plan.md).

## 2. Design Decisions
1. **Accounts belong to the ingestion service.** The constitution gives it token verification, and activities are submitted there.
2. **Access tokens are JWTs that last 15 minutes.** Both services verify them with a shared secret (`JWT_SECRET`, HS256), so they need no call to each other. Neither service starts without a secret of at least 32 characters. Docker Compose supplies a public default for local use only.
3. **Refresh tokens are random, last 30 days and work once.** Only their hashes are stored. Reusing an old one ends the session, because it means the token was copied. A repeat within 60 seconds is allowed, for phones that lose the response.
4. **Passwords are hashed with Argon2id** at OWASP's minimum settings. A failed sign-in does not reveal whether the account exists.
5. **Squads are joined by invite code.** Any member can share the code. Submitting for a squad requires membership.
6. **The request no longer accepts `user_id` or `xp_earned`.** The Kafka event keeps both fields, now filled by the server, so its contract and the scoring service's logic are unchanged.
7. **Any signed-in user can read any squad's leaderboard,** because squads compete with each other.

## 3. XP Rules
| Activity | XP | Highest average speed accepted |
| :--- | :--- | :--- |
| `RUN` | 1 per 10 m | 10 m/s |
| `WALK` | 1 per 10 m | 4 m/s |
| `CYCLING` | 1 per 30 m | 25 m/s |
| `HIIT` | 10 per minute | 10 m/s |

Activities longer than 24 hours or dated more than 5 minutes in the future are rejected. The rules are in `app/xp.py` and the limits in `app/schemas.py`.

## 4. Target Files
```text
infra/postgres/init/03_ingestion_auth.sql       # New: users, sessions, squads, members
services/ingestion-fastapi/app/
├── security.py                                 # New: password hashing and tokens
├── dependencies.py                             # New: signed-in user, database session
├── xp.py                                       # New: XP rules
└── routers/{auth,squads}.py                    # New: endpoints
services/scoring-springboot/src/main/java/com/fitquest/scoring/config/
└── {SecurityConfig,JwtProperties}.java         # New: token check on read endpoints
```

## 5. Known Limits
- A plausible but invented distance is still accepted. Step 3 calculates distance from GPS points.
- Signing out ends the session, but its access token works until it expires, up to 15 minutes later.
- Nobody can leave a squad or be removed from one yet.
- Repeated sign-in attempts are not limited. See "Before Opening It to the Public" in the overall plan.
