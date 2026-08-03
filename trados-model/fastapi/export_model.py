"""
TradOS — Export Model for Production
=====================================
Run this AFTER training the model with global_model.py.
It reads the trained model pickle and exports the two files
that the FastAPI server needs:

  model_v2.pkl    — the sklearn GradientBoostingClassifier
  config_v2.json  — feature columns, thresholds, metadata

Usage:
    python export_model.py

Expects trados_global_v2.pkl (output of global_model.py) in the current directory.
"""

import json
import pickle
import sys

INPUT_PKL = "trados_global_v2.pkl"
OUTPUT_MODEL = "model_v2.pkl"
OUTPUT_CONFIG = "config_v2.json"

# ── Feature column order (must match hydrate_features output) ──
FEATURE_COLS = [
    "lot_vs_avg", "lot_vs_median", "consecutive_losses", "consecutive_wins",
    "minutes_since_last", "gap_vs_avg", "trades_today", "intensity_vs_avg",
    "daily_pnl_before", "drawdown_from_peak", "hour", "is_off_hours",
    "session_hours", "day_of_week", "is_friday", "prev_trade_was_loss",
    "prev_trade_pnl_norm", "weekly_pnl_norm", "avg_hold_ratio", "symbol_switch",
    "account_daily_loss_pct_of_limit",
    "account_max_drawdown_pct_of_limit",
    "size_vs_plan_max",
    "instrument_volatility_zscore",
    "news_window_flag",
    "spread_vs_avg",
    "is_revenge_candidate",
    "is_tilt_candidate",
    "is_fomo_candidate",
    "late_night_flag",
]


def main():
    print(f"Loading {INPUT_PKL}...")

    try:
        with open(INPUT_PKL, "rb") as f:
            bundle = pickle.load(f)
    except FileNotFoundError:
        print(f"ERROR: {INPUT_PKL} not found. Run global_model.py first to train the model.")
        sys.exit(1)

    # The bundle from global_model.py contains either:
    # - A dict with 'model', 'scaler', 'features' keys (v1 format)
    # - A raw sklearn model (v2 format)
    if isinstance(bundle, dict):
        model = bundle.get("model")
        feature_cols = bundle.get("features", FEATURE_COLS)
        warning_threshold = bundle.get("warning_threshold", 0.35)
        critical_threshold = bundle.get("critical_threshold", 0.58)
    else:
        # Assume it's the raw model
        model = bundle
        feature_cols = FEATURE_COLS
        warning_threshold = 0.35
        critical_threshold = 0.58

    if model is None:
        print("ERROR: Could not extract model from pickle bundle.")
        sys.exit(1)

    # Verify it has predict_proba
    if not hasattr(model, "predict_proba"):
        print("ERROR: Model does not have predict_proba. Is it a classifier?")
        sys.exit(1)

    print(f"  Model type: {type(model).__name__}")
    print(f"  Features:   {len(feature_cols)}")
    if hasattr(model, "n_estimators"):
        print(f"  Trees:      {model.n_estimators}")

    # Export model
    with open(OUTPUT_MODEL, "wb") as f:
        pickle.dump(model, f)
    print(f"  Saved {OUTPUT_MODEL}")

    # Export config
    config = {
        "feature_cols": feature_cols,
        "warning_threshold": warning_threshold,
        "critical_threshold": critical_threshold,
        "model_type": type(model).__name__,
        "n_features": len(feature_cols),
    }

    if hasattr(model, "feature_importances_"):
        importances = dict(zip(feature_cols, model.feature_importances_.tolist()))
        config["feature_importances"] = importances

    with open(OUTPUT_CONFIG, "w") as f:
        json.dump(config, f, indent=2)
    print(f"  Saved {OUTPUT_CONFIG}")

    print("\nDone. Copy model_v2.pkl and config_v2.json to the fastapi/ folder.")


if __name__ == "__main__":
    main()
