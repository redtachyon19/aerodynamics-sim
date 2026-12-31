"""Load an era parameter file (config/eras/*.toml) into the model dataclasses."""

import tomllib
from pathlib import Path

from vehicle.aero import AeroLag, PeakedCurve, TwoStationMap
from vehicle.heave import HeaveParams
from vehicle.heave_pitch import Axle, HeavePitchParams

CONFIG_DIR = Path(__file__).resolve().parent.parent / "config" / "eras"
DEFAULT = CONFIG_DIR / "illustrative.toml"


def load_raw(path: Path | str = DEFAULT) -> dict:
    with open(path, "rb") as fh:
        return tomllib.load(fh)


def load_lag(raw: dict) -> AeroLag:
    return AeroLag(**raw["lag"])


def load_heave(path: Path | str = DEFAULT) -> HeaveParams:
    raw = load_raw(path)
    h = dict(raw["heave"])
    curve = PeakedCurve(**h.pop("aero"))
    return HeaveParams(rho=raw["air"]["rho"], curve=curve, lag=load_lag(raw), **h)


def load_heave_pitch(path: Path | str = DEFAULT) -> HeavePitchParams:
    raw = load_raw(path)
    hp = raw["heave_pitch"]
    a = (1.0 - hp["front_weight_fraction"]) * hp["wheelbase"]
    return HeavePitchParams(
        m_s=hp["m_s"], I_y=hp["I_y"], a=a, b=hp["wheelbase"] - a,
        front=Axle(**hp["front"]), rear=Axle(**hp["rear"]),
        rho=raw["air"]["rho"], S=hp["S"],
        aero=TwoStationMap(**hp["aero"]), lag=load_lag(raw),
    )
