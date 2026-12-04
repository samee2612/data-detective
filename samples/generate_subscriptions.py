"""Generate samples/subscriptions_2024.xlsx (run: python3 samples/generate_subscriptions.py samples/subscriptions_2024.xlsx).

A SaaS subscription export with planted stories:
1. The Basic plan's price rose from $19 to $25 on 2024-04-01. Basic cancellations roughly triple in April-May.
2. Payment failures in Brazil jump in Jun-Jul (a payment-provider problem), causing "payment_failed" churn.
3. Customers who came from the "Partner" channel churn about half as often as others.
Messy bits: mixed plan-name case, MRR sometimes stored as "$1,234", a few blank countries, duplicate rows.
"""
import random, sys
from datetime import date, timedelta
import pandas as pd

random.seed(7)
plans = {"Basic": 19, "Pro": 49, "Team": 129}
countries = ["US", "UK", "Germany", "India", "Brazil", "Canada"]
channels = ["Organic", "Paid Ads", "Partner", "Referral"]
rows = []
cid = 5000
start = date(2024, 1, 1)
for day in range(366):
    d = start + timedelta(days=day)
    for _ in range(random.randint(3, 7)):  # new signups per day
        cid += 1
        plan = random.choices(list(plans), weights=[55, 33, 12])[0]
        country = random.choices(countries, weights=[35, 12, 12, 18, 13, 10])[0]
        channel = random.choice(channels)
        seats = 1 if plan != "Team" else random.randint(3, 15)
        price = plans[plan] if not (plan == "Basic" and d >= date(2024, 4, 1)) else 25
        # churn probability per month
        cancel_date, reason = None, None
        m = d
        while m < date(2024, 12, 31):
            m = m + timedelta(days=30)
            p = {"Basic": 0.06, "Pro": 0.035, "Team": 0.02}[plan]
            if plan == "Basic" and date(2024, 4, 1) <= m <= date(2024, 5, 31):
                p *= 3.2
            if channel == "Partner":
                p *= 0.5
            if random.random() < p:
                cancel_date = m
                reason = "price" if (plan == "Basic" and date(2024, 4, 1) <= m <= date(2024, 5, 31) and random.random() < 0.7) \
                    else random.choice(["switched_competitor", "no_longer_needed", "too_complex", "other"])
                break
            if country == "Brazil" and date(2024, 6, 1) <= m <= date(2024, 7, 31) and random.random() < 0.18:
                cancel_date, reason = m, "payment_failed"
                break
        if cancel_date and cancel_date > date(2024, 12, 31):
            cancel_date, reason = None, None
        mrr = round(price * seats, 2)
        rows.append({
            "customer_id": f"C{cid}",
            "signup_date": d.isoformat(),
            "plan": plan,
            "seats": seats,
            "mrr": mrr,
            "country": country,
            "acquisition_channel": channel,
            "status": "cancelled" if cancel_date else "active",
            "cancel_date": cancel_date.isoformat() if cancel_date else "",
            "cancel_reason": reason or "",
        })

df = pd.DataFrame(rows)
# messy data
idx = df.sample(frac=0.08, random_state=1).index
df.loc[idx, "plan"] = df.loc[idx, "plan"].str.upper()
idx = df.sample(frac=0.04, random_state=2).index
df.loc[idx, "plan"] = df.loc[idx, "plan"].str.lower() + " "
df["mrr"] = df["mrr"].astype(object)
idx = df.sample(frac=0.1, random_state=3).index
df.loc[idx, "mrr"] = df.loc[idx, "mrr"].map(lambda v: f"${v:,.2f}")
idx = df.sample(frac=0.01, random_state=4).index
df.loc[idx, "country"] = ""
df = pd.concat([df, df.sample(12, random_state=5)]).sort_values("signup_date").reset_index(drop=True)
df.to_excel(sys.argv[1], index=False, sheet_name="subscriptions")
print(len(df), "rows")
