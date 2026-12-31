"""Shared matplotlib style for every figure in the project.

Colours come from one validated palette (categorical slots checked for colour-blind
separation, the blue ramp checked as an ordinal ramp). Roles, not raw hex, are used in
the figure code:
  categorical  BLUE, ORANGE, AQUA  identity of up to three series, always in this order
  ordinal      RAMP                an ordered parameter (speed, damping), light to dark
  ink          TEXT, TEXT2, MUTED  all text; text never takes a series colour
"""

import matplotlib as mpl
import matplotlib.pyplot as plt
from matplotlib.colors import LinearSegmentedColormap

SURFACE = "#fcfcfb"
TEXT, TEXT2, MUTED = "#0b0b0b", "#52514e", "#8a8983"
GRID = "#e8e7e3"
BLUE, ORANGE, AQUA = "#2a78d6", "#eb6834", "#1baf7a"
RAMP = ["#86b6ef", "#3987e5", "#1c5cab", "#0d366b"]
SPEED_CMAP = LinearSegmentedColormap.from_list("speed", ["#b7d3f6", "#5598e7", "#256abf", "#0d366b"])


def apply() -> None:
    mpl.rcParams.update({
        "figure.facecolor": SURFACE, "axes.facecolor": SURFACE, "savefig.facecolor": SURFACE,
        "figure.dpi": 110, "savefig.dpi": 170, "savefig.bbox": "tight",
        "font.family": "sans-serif", "font.size": 10.5,
        "text.color": TEXT, "axes.labelcolor": TEXT2, "axes.titlecolor": TEXT,
        "axes.titlesize": 11.5, "axes.titleweight": "semibold", "axes.titlelocation": "left", "axes.titlepad": 10,
        "axes.edgecolor": MUTED, "axes.linewidth": 0.8,
        "axes.spines.top": False, "axes.spines.right": False,
        "axes.grid": True, "grid.color": GRID, "grid.linewidth": 0.8, "axes.axisbelow": True,
        "xtick.color": TEXT2, "ytick.color": TEXT2, "xtick.major.size": 3, "ytick.major.size": 3,
        "lines.linewidth": 2.0, "lines.solid_capstyle": "round", "lines.solid_joinstyle": "round",
        "legend.frameon": False, "legend.fontsize": 9.5,
    })


def dot(ax, x, y, color, size=7.5, **kw):
    """End-marker with a surface-coloured ring so it stays legible over lines."""
    return ax.plot([x], [y], "o", ms=size, color=color, mec=SURFACE, mew=1.8, zorder=6, **kw)


def note(ax, x, y, text, **kw):
    kw.setdefault("color", TEXT2)
    kw.setdefault("fontsize", 9.5)
    return ax.annotate(text, (x, y), **kw)


def refline(ax, *, x=None, y=None, label=None, color=MUTED, lw=1.0, **kw):
    """Thin solid reference line (a threshold or equilibrium), optionally labelled."""
    if x is not None:
        ax.axvline(x, color=color, lw=lw, zorder=1.5, **kw)
    if y is not None:
        ax.axhline(y, color=color, lw=lw, zorder=1.5, **kw)


def save(fig, path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    fig.savefig(path)
    plt.close(fig)
