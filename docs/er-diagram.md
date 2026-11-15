# Entity Relationship Diagram

```mermaid
erDiagram
    farms ||o|{ sensors : owns
    farms ||o|{ sensor_readings : records
    farms ||o|{ weather_records : records
    sensors ||o|{ sensor_readings : produces

    farms {
        serial id PK
        text farmer_name
        text mobile UK
        text password_hash
        text salt
        text farm_name
        text farm_location
        text village
        text district
        text state
        text farm_area
        text area_unit
        text soil_type
        text crop_name
        text planting_date
        text growth_stage
        text preferred_language
        double precision latitude
        double precision longitude
        timestamptz created_at
    }

    sensors {
        serial id PK
        int farm_id FK
        text sensor_name
        text sensor_id
        text sensor_type
        text associated_farm
        text sensor_location
        text installation_date
        text status
    }

    sensor_readings {
        serial id PK
        int farm_id FK
        text sensor_id
        text sensor_type
        real moisture
        real temperature
        real humidity
        real value
        text unit
        text status
        timestamptz recorded_at
    }

    weather_records {
        serial id PK
        int farm_id FK
        double precision latitude
        double precision longitude
        text city
        text country
        real temperature
        real feels_like
        real humidity
        real pressure
        real wind_speed
        text description
        text icon
        jsonb payload
        timestamptz recorded_at
    }
```

## Notes

- `farms` holds both farmer account data and farm details in a single table (denormalized demo schema).
- `sensor_readings` is append-only: every ingest inserts a new row with `recorded_at`. Nothing is overwritten.
- `weather_records` stores OpenWeatherMap snapshots keyed by farm.
