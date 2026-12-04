"""Generate samples/sales_2024.csv (run: python3 samples/generate_sales.py samples/sales_2024.csv) with planted stories:
1. West region revenue drops ~45% in Q3 (Jul-Sep).
2. SKU-114 (top seller) stocks out in Aug: near-zero units for 5 weeks.
3. Returns appear as negative quantity rows (ambiguity for the agent to ask about).
4. Messy data: some revenue as "$1,234.50" strings, mixed region case, a few duplicates, mixed date formats.
"""
import random, csv, sys
from datetime import date, timedelta
random.seed(42)
regions = ["North", "South", "East", "West"]
products = {"SKU-101": ("Desk Lamp", 39.0), "SKU-114": ("Ergo Chair", 249.0), "SKU-120": ("Standing Desk", 499.0),
            "SKU-133": ("Monitor Arm", 89.0), "SKU-147": ("Cable Kit", 19.0)}
channels = ["Online", "Retail", "Partner"]
rows = []; oid = 10000
d = date(2024, 1, 1)
while d <= date(2024, 12, 31):
    for region in regions:
        for sku, (name, price) in products.items():
            n = random.randint(1, 3)
            for _ in range(n):
                qty = random.randint(1, 8)
                season = 1.0 + 0.15 * (d.month in (11, 12))
                if region == "West" and d.month in (7, 8, 9):
                    qty = max(1, int(qty * 0.55)) if random.random() < 0.8 else qty
                if sku == "SKU-114" and date(2024, 8, 5) <= d <= date(2024, 9, 8):
                    if random.random() < 0.9: continue
                qty = max(1, int(round(qty * season)))
                disc = random.choice([0, 0, 0, 0.05, 0.1])
                rev = round(qty * price * (1 - disc), 2)
                oid += 1
                rows.append([f"ORD-{oid}", d, region, sku, name, random.choice(channels), qty, price, disc, rev])
                if random.random() < 0.03:  # return
                    oid += 1
                    rq = -random.randint(1, qty)
                    rows.append([f"ORD-{oid}", d + timedelta(days=random.randint(3, 20)), region, sku, name,
                                 "Online", rq, price, 0, round(rq * price, 2)])
    d += timedelta(days=1)
rows = [r for r in rows if r[1] <= date(2024, 12, 31)]
rows.sort(key=lambda r: r[1])
out = []
for r in rows:
    r = list(r)
    dt = r[1]
    r[1] = dt.strftime("%m/%d/%Y") if random.random() < 0.15 else dt.isoformat()
    if random.random() < 0.08: r[2] = r[2].upper()
    elif random.random() < 0.05: r[2] = r[2].lower() + " "
    if random.random() < 0.1: r[9] = f"${r[9]:,.2f}"
    out.append(r)
    if random.random() < 0.004: out.append(list(r))  # duplicate
with open(sys.argv[1], "w", newline="") as f:
    w = csv.writer(f)
    w.writerow(["order_id", "order_date", "region", "sku", "product", "channel", "quantity", "unit_price", "discount", "revenue"])
    w.writerows(out)
print(len(out), "rows")
