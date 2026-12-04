---
name: analysis-playbook
description: House method for exploratory data analysis and the chart style rules for Data Detective. Load before cleaning data, testing hypotheses, or drawing any chart.
---

# Analysis playbook

## Cleaning
- Parse dates with `pd.to_datetime(col, format="mixed")`; report how many failed to parse.
- Money stored as text: strip `$`, `,` and spaces, then `astype(float)`.
- Categories: `.str.strip().str.title()` and report every value that changed.
- Drop only *exact* duplicate rows. Keep outliers and negative values, but flag them.
- Negative quantities or revenue usually mean returns or refunds: flag them as an ambiguity, never delete them silently.
- Save cleaned data as `data/clean.parquet`.

## Large files
- Script output is cut at 12,000 characters: print summaries (`head()`, `describe()`, grouped totals), never whole tables.
- After cleaning, always load `data/clean.parquet`, which is much faster than re-reading the CSV.
- Above about a million rows, read only the columns you need (`usecols=`).

## Investigating a change ("why did X drop?")
1. Confirm the change: compare the period to the previous period and to the same period last year if available. Give absolute and % change.
2. Decompose: group by every categorical column (region, product, channel, ...) and compute each group's contribution to the total change. The biggest contributors are the story.
3. Separate volume from price: is it fewer units, lower prices, or bigger discounts?
4. Look at time inside the period (weekly) to spot sudden breaks such as a stockout or a lost customer. A run of near-zero weeks for a normally steady item is a supply problem, not a demand problem.
5. Check that the finding is not an artefact of returns, duplicates or a cleaning choice.

## Writing findings
- Title states the finding, not the method: "West revenue fell 45% in Q3", not "Regional analysis".
- Evidence always has the before and after numbers and the % change.
- Severity: high = explains most of the change in question; medium = real but smaller; low = context.

## Chart style rules
```python
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
plt.rcParams.update({
    "figure.figsize": (8, 4.5), "figure.dpi": 150,
    "axes.spines.top": False, "axes.spines.right": False,
    "axes.grid": True, "grid.alpha": 0.25, "axes.titleweight": "bold",
    "axes.titlesize": 13, "axes.labelsize": 10, "font.size": 10,
})
HIGHLIGHT, MUTED = "#E4572E", "#A0AEC0"
```
- One message per chart. The title says the takeaway ("West collapsed in Q3"), not just the variables.
- Colour the series that matters with `HIGHLIGHT` and everything else with `MUTED`. Never use a rainbow.
- Bars for comparing categories, lines for time. Sort bars by value. Start bar axes at zero.
- Format money axes with `matplotlib.ticker.FuncFormatter(lambda v, _: f"${v/1000:.0f}k")`.
- Annotate the key number directly on the chart instead of relying on a legend.
- Always `plt.tight_layout()` and `plt.savefig(path)` then `plt.close()`.
