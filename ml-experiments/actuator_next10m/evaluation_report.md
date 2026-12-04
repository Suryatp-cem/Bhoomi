# Actuator next-10-minute experiment (offline)

Generated: 2026-11-18T17:36:07.301353+00:00

> **WARNING:** PREDICTS IRRIGATION ACTUATOR ACTIVITY (next 10-minute interval), NOT agronomic irrigation need. Reconstructed actuator/valve activity from telemetry; does not prove irrigation was needed.

## Sources

- `/Users/suryatp/Downloads/Soil Moisture, Irrigation Actuator and Weather Dat/02_processed_data/merged/dataset_zone_1.csv`
- `/Users/suryatp/Downloads/Soil Moisture, Irrigation Actuator and Weather Dat/02_processed_data/merged/dataset_zone_2.csv`
- `/Users/suryatp/Downloads/Soil Moisture, Irrigation Actuator and Weather Dat/02_processed_data/merged/dataset_zone_3.csv`
- `/Users/suryatp/Downloads/Soil Moisture, Irrigation Actuator and Weather Dat/02_processed_data/merged/dataset_zone_4.csv`
- `/Users/suryatp/Downloads/Soil Moisture, Irrigation Actuator and Weather Dat/02_processed_data/merged/dataset_zone_5.csv`

## Target

- `y_next10_actuator_active`: `y_next10(t) = 1 if irrigation_duration_minutes(t+1) > 0 else 0` (actuator active in next 10-min bin)

## Features (in order)

- `irrigation_duration_minutes`
- `liters_total`
- `water_vol_past_4h`
- `irrig_any_past_1h`
- `weather_temp`
- `weather_humidity`
- `weather_rain`
- `weather_pressure`
- `weather_wind_speed`
- `weather_radiation`
- `soil_temperature_0-7cm`
- `soil_temperature_7-18cm`
- `ec`
- `ph`
- `soil_moisture`
- `hour`
- `month`
- `dayofyear`
- `dow`
- `sector`

## Data preparation

- Total usable rows: 166290 (positives 6059, negatives 160231, rate 0.036436)
- Dropped final rows per sector: 5; dropped non-10min-next transitions: 0
- Leaky columns present in features: []

| Sector | Raw rows | Usable | Pos | Neg | Pos rate | Time range |
|---:|---:|---:|---:|---:|---:|---|
| 1 | 33259 | 33258 | 718 | 32540 | 0.021589 | 2025-02-09 00:00:00 to 2025-09-27 23:00:00 |
| 2 | 33259 | 33258 | 1805 | 31453 | 0.054273 | 2025-02-09 00:00:00 to 2025-09-27 23:00:00 |
| 3 | 33259 | 33258 | 310 | 32948 | 0.009321 | 2025-02-09 00:00:00 to 2025-09-27 23:00:00 |
| 4 | 33259 | 33258 | 2581 | 30677 | 0.077605 | 2025-02-09 00:00:00 to 2025-09-27 23:00:00 |
| 5 | 33259 | 33258 | 645 | 32613 | 0.019394 | 2025-02-09 00:00:00 to 2025-09-27 23:00:00 |

## Validation windows

### W1_early_to_may
- train ['2025-02-09 00:00:00', '2025-04-30 23:50:00'] n=58320 pos=1036 rate=0.01776406035665295
- val   ['2025-05-01 00:00:00', '2025-05-31 23:50:00'] n=22320 pos=1660 rate=0.07437275985663082
- test  ['2025-06-01 00:00:00', '2025-06-30 23:50:00'] n=21600 pos=2602 rate=0.12046296296296297
- threshold (val, max F1): 0.5 (val F1 0.9040)

| Model | Precision | Recall | F1 | PR-AUC | ROC-AUC | Acc | CM(tn,fp,fn,tp) |
|---|---:|---:|---:|---:|---:|---:|---|
| Always-negative | 0.0000 | 0.0000 | 0.0000 | 0.1205 | 0.5000 | 0.8795 | (18998,0,2602,0) |
| Persistence | 0.9028 | 0.9028 | 0.9028 | 0.8267 | 0.9447 | 0.9766 | (18745,253,253,2349) |
| HistGradientBoosting | 0.9725 | 0.8551 | 0.9100 | 0.9438 | 0.9830 | 0.9796 | (18935,63,377,2225) |
- HGB minus persistence: F1 +0.0073, PR-AUC +0.1171 (None means undefined), Recall -0.0477, Precision +0.0697
- Beats persistence (F1 and PR-AUC): **True**

**By sector (test, HGB vs persistence):**
| Sector | Pers F1 | HGB F1 | ΔF1 | Pers PR-AUC | HGB PR-AUC | ΔPR-AUC | Pos rate |
|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | 0.8902 | 0.9123 | +0.0220 | 0.8009 | 0.9286 | +0.1278 | 0.0759 |
| 2 | 0.8983 | 0.8999 | +0.0016 | 0.8306 | 0.9511 | +0.1205 | 0.2322 |
| 3 | 0.8537 | 0.9211 | +0.0674 | 0.7301 | 0.8730 | +0.1429 | 0.0095 |
| 4 | 0.9165 | 0.9201 | +0.0036 | 0.8597 | 0.9587 | +0.0991 | 0.2356 |
| 5 | 0.8868 | 0.9026 | +0.0158 | 0.7920 | 0.9265 | +0.1346 | 0.0491 |

### W2_spring_to_jun
- train ['2025-02-09 00:00:00', '2025-05-15 23:50:00'] n=69120 pos=1703 rate=0.024638310185185187
- val   ['2025-05-16 00:00:00', '2025-06-15 23:50:00'] n=22320 pos=2576 rate=0.11541218637992831
- test  ['2025-06-16 00:00:00', '2025-07-15 23:50:00'] n=21600 pos=1502 rate=0.06953703703703704
- threshold (val, max F1): 0.5 (val F1 0.9197)

| Model | Precision | Recall | F1 | PR-AUC | ROC-AUC | Acc | CM(tn,fp,fn,tp) |
|---|---:|---:|---:|---:|---:|---:|---|
| Always-negative | 0.0000 | 0.0000 | 0.0000 | 0.0695 | 0.5000 | 0.9305 | (20098,0,1502,0) |
| Persistence | 0.8748 | 0.8748 | 0.8748 | 0.7740 | 0.9327 | 0.9826 | (19910,188,188,1314) |
| HistGradientBoosting | 0.8860 | 0.8589 | 0.8722 | 0.9106 | 0.9795 | 0.9825 | (19932,166,212,1290) |
- HGB minus persistence: F1 -0.0026, PR-AUC +0.1365 (None means undefined), Recall -0.0160, Precision +0.0112
- Beats persistence (F1 and PR-AUC): **False**

**By sector (test, HGB vs persistence):**
| Sector | Pers F1 | HGB F1 | ΔF1 | Pers PR-AUC | HGB PR-AUC | ΔPR-AUC | Pos rate |
|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | 0.8252 | 0.8273 | +0.0022 | 0.6867 | 0.8644 | +0.1777 | 0.0331 |
| 2 | 0.8859 | 0.8910 | +0.0051 | 0.7979 | 0.9377 | +0.1398 | 0.1137 |
| 3 | 0.6000 | 0.6000 | +0.0000 | 0.3605 | 0.6069 | +0.2464 | 0.0012 |
| 4 | 0.8952 | 0.8843 | -0.0109 | 0.8210 | 0.9335 | +0.1125 | 0.1877 |
| 5 | 0.6154 | 0.6304 | +0.0151 | 0.3833 | 0.6179 | +0.2346 | 0.0120 |

### W3_may_to_jul
- train ['2025-02-09 00:00:00', '2025-05-31 23:50:00'] n=80640 pos=2696 rate=0.03343253968253968
- val   ['2025-06-01 00:00:00', '2025-06-30 23:50:00'] n=21600 pos=2602 rate=0.12046296296296297
- test  ['2025-07-01 00:00:00', '2025-07-31 23:50:00'] n=22320 pos=597 rate=0.02674731182795699
- threshold (val, max F1): 0.45555836084175466 (val F1 0.9172)

| Model | Precision | Recall | F1 | PR-AUC | ROC-AUC | Acc | CM(tn,fp,fn,tp) |
|---|---:|---:|---:|---:|---:|---:|---|
| Always-negative | 0.0000 | 0.0000 | 0.0000 | 0.0267 | 0.5000 | 0.9733 | (21723,0,597,0) |
| Persistence | 0.8141 | 0.8141 | 0.8141 | 0.6677 | 0.9045 | 0.9901 | (21612,111,111,486) |
| HistGradientBoosting | 0.8805 | 0.8023 | 0.8396 | 0.8442 | 0.9690 | 0.9918 | (21658,65,118,479) |
- HGB minus persistence: F1 +0.0255, PR-AUC +0.1766 (None means undefined), Recall -0.0117, Precision +0.0664
- Beats persistence (F1 and PR-AUC): **True**

**By sector (test, HGB vs persistence):**
| Sector | Pers F1 | HGB F1 | ΔF1 | Pers PR-AUC | HGB PR-AUC | ΔPR-AUC | Pos rate |
|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | 0.7692 | 0.8478 | +0.0786 | 0.5944 | 0.8147 | +0.2203 | 0.0116 |
| 2 | 0.5000 | 0.5000 | +0.0000 | 0.2504 | 0.5018 | +0.2513 | 0.0009 |
| 3 | 0.5000 | 0.5000 | +0.0000 | 0.2502 | 0.5017 | +0.2515 | 0.0004 |
| 4 | 0.8498 | 0.8584 | +0.0086 | 0.7378 | 0.8897 | +0.1518 | 0.1044 |
| 5 | 0.6438 | 0.7302 | +0.0863 | 0.4203 | 0.6807 | +0.2603 | 0.0164 |

### W4_expanding_to_aug
- train ['2025-02-09 00:00:00', '2025-06-30 23:50:00'] n=102240 pos=5298 rate=0.05181924882629108
- val   ['2025-07-01 00:00:00', '2025-07-31 23:50:00'] n=22320 pos=597 rate=0.02674731182795699
- test  ['2025-08-01 00:00:00', '2025-08-31 23:50:00'] n=22320 pos=164 rate=0.007347670250896057
- threshold (val, max F1): 0.5 (val F1 0.8494)

| Model | Precision | Recall | F1 | PR-AUC | ROC-AUC | Acc | CM(tn,fp,fn,tp) |
|---|---:|---:|---:|---:|---:|---:|---|
| Always-negative | 0.0000 | 0.0000 | 0.0000 | 0.0073 | 0.5000 | 0.9927 | (22156,0,164,0) |
| Persistence | 0.6220 | 0.6220 | 0.6220 | 0.3896 | 0.8096 | 0.9944 | (22094,62,62,102) |
| HistGradientBoosting | 0.8462 | 0.6037 | 0.7046 | 0.6111 | 0.9007 | 0.9963 | (22138,18,65,99) |
- HGB minus persistence: F1 +0.0827, PR-AUC +0.2215 (None means undefined), Recall -0.0183, Precision +0.2242
- Beats persistence (F1 and PR-AUC): **True**

**By sector (test, HGB vs persistence):**
| Sector | Pers F1 | HGB F1 | ΔF1 | Pers PR-AUC | HGB PR-AUC | ΔPR-AUC | Pos rate |
|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | 0.0000 | 0.0000 | +0.0000 | n/a | n/a | n/a | 0.0000 |
| 2 | 0.0000 | 0.0000 | +0.0000 | n/a | n/a | n/a | 0.0000 |
| 3 | 0.0000 | 0.0000 | +0.0000 | n/a | n/a | n/a | 0.0000 |
| 4 | 0.6348 | 0.7000 | +0.0652 | 0.4124 | 0.6313 | +0.2189 | 0.0258 |
| 5 | 0.5918 | 0.7160 | +0.1242 | 0.3548 | 0.6036 | +0.2488 | 0.0110 |

## Summary

- Evaluated windows: 4 / 4
- Beat persistence in all evaluated windows (F1 and PR-AUC): **False**
- Windows beating persistence: ['W1_early_to_may', 'W3_may_to_jul', 'W4_expanding_to_aug']
- Windows not beating persistence: ['W2_spring_to_jun']
- Mean ΔF1 (HGB - persistence): 0.028212470590296662
- Mean ΔPR-AUC (HGB - persistence): 0.16291430720169553
- Candidate artifact saved: **False**
- Decision: Not saved as successful candidate: did not demonstrate a meaningful and reasonably consistent improvement over persistence across all evaluated chronological windows.
