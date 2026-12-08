export const PYTHON_ANALYTICS_SNIPPET = `# analytics.py — Case Study I, II, III Edge Analytics Core
import math
from statistics import median

def classify_ards_sf(spo2_window, fio2, perfusion_index, window_size=30):
    if perfusion_index < 0.5:
        return None, "POOR_SIGNAL"
    if len(spo2_window) < window_size:
        return None, "WARMING_UP"
    smoothed_spo2 = median(spo2_window[-window_size:])
    if smoothed_spo2 > 97.0:
        return smoothed_spo2 / fio2, "NORMAL"
    sf_ratio = smoothed_spo2 / fio2
    if sf_ratio <= 148:
        return sf_ratio, "SEVERE_RANGE"
    elif sf_ratio <= 235:
        return sf_ratio, "MODERATE_RANGE"
    elif sf_ratio <= 315:
        return sf_ratio, "MILD_RANGE"
    return sf_ratio, "NORMAL"

def compute_map(sbp, dbp):
    return (sbp + 2.0 * dbp) / 3.0

def nws_heat_index_f(temp_c, rh):
    T = temp_c * 9.0 / 5.0 + 32.0
    simple = 0.5 * (T + 61.0 + ((T - 68.0) * 1.2) + (rh * 0.094))
    if (simple + T) / 2.0 < 80.0:
        return simple
    hi = (-42.379 + 2.04901523*T + 10.14333127*rh - 0.22475541*T*rh
          - 0.00683783*T*T - 0.05481717*rh*rh + 0.00122874*T*T*rh
          + 0.00085282*T*rh*rh - 0.00000199*T*T*rh*rh)
    if rh < 13 and 80 <= T <= 112:
        hi -= ((13 - rh) / 4.0) * math.sqrt((17 - abs(T - 95.0)) / 17.0)
    elif rh > 85 and 80 <= T <= 87:
        hi += ((rh - 85) / 10.0) * ((87 - T) / 5.0)
    return hi`;

export const PYTHON_TRAIN_SNIPPET = `# train.py — Case Study II Hypotension Model Comparison (Logistic Regression vs Random Forest)
from sklearn.linear_model import LogisticRegression
from sklearn.ensemble import RandomForestClassifier
from sklearn.metrics import precision_score, recall_score, average_precision_score

# Features extracted over last 10 MAP readings:
# [latest, mean, minimum, spread, slope, recent_change]
lr = LogisticRegression(max_iter=500).fit(X_train, y_train)
rf = RandomForestClassifier(n_estimators=50, random_state=42).fit(X_train, y_train)

for name, model in [("Logistic Regression", lr), ("Random Forest", rf)]:
    probs = model.predict_proba(X_test)[:, 1]
    preds = (probs >= 0.5).astype(int)
    print(name,
          "Precision:", precision_score(y_test, preds),
          "Recall:", recall_score(y_test, preds),
          "PR-AUC:", average_precision_score(y_test, probs))`;
