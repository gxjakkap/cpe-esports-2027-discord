# ER diagram: SQLite + Drizzle schema

The tables from [plan.md](plan.md#tables). Solid lines are foreign keys. Dotted lines share a
`student_id` with no foreign key.

```mermaid
erDiagram
    games ||--o{ game_categories : "cascade"
    games ||--o{ teams : "cascade"
    games ||--o{ participant_games : "cascade"
    games ||--o{ game_managers : "cascade"
    teams |o--o{ participant_games : "set null"
    participants ||--o{ participant_games : "cascade"
    staff ||--o{ staff_departments : "cascade"
    departments ||--o{ staff_departments : "cascade"
    staff ||--o{ game_managers : "cascade"
    participants |o..o| links : "student_id, no FK"
    staff |o..o| links : "student_id, no FK"

    settings {
        text key PK
        text value
    }

    games {
        integer id PK "autoincrement, creation order"
        text slug UK
        text name
        text emoji
        text role_id
        integer role_owned "boolean"
        text manager_role_id
    }

    game_categories {
        integer game_id PK, FK
        integer position PK "1 main, 2+ overflow"
        text category_id
    }

    departments {
        integer id PK
        text slug UK
        text name
        integer barred "boolean, default false"
        text role_id
        integer role_owned "boolean"
    }

    teams {
        integer id PK
        integer game_id FK "unique with name"
        text name "unique with game_id"
        text role_id
        text text_channel_id
        text voice_channel_id
    }

    participants {
        text student_id PK
        text nickname
        integer alumni "boolean, default false"
        text secret_hash "nullable, required when alumni"
    }

    participant_games {
        text student_id PK, FK
        integer game_id PK, FK
        integer team_id FK "nullable"
    }

    staff {
        text student_id PK
        text nickname
    }

    staff_departments {
        text student_id PK, FK
        integer department_id PK, FK
    }

    game_managers {
        text student_id PK, FK
        integer game_id PK, FK
    }

    links {
        text student_id PK
        text discord_user_id UK
    }

    alumni_attempts {
        text discord_user_id PK
        integer failed_count "default 0, locked at 5"
    }
```
