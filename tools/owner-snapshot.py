#!/usr/bin/env python3
"""Build the owner dashboard's sales snapshot on this PC and (optionally) upload it.

The store and Stripe keys never leave this PC: this script reads them at run
time, turns the last 30 days into TOTALS ONLY (no order numbers, buyer cities
or postcodes, emails, install ids or charge ids), and posts one JSON object to
the worker's POST /v1/owner/snapshot, signed with a separate upload secret.

Dry run by default: prints the JSON it would send (it never contains a key).

  python tools/owner-snapshot.py            # dry run
  python tools/owner-snapshot.py --send     # sign and upload

Sources (each optional; a failed source becomes {"error": "..."} and the rest
still go):
  stripe  %USERPROFILE%\\.secrets\\stripe-readonly-key.txt (restricted read-only key)
          GET /v1/charges, last 30 days: per UTC day and currency gross, refunded,
          fees, net and count; succeeded charges by card country.
  play    the Play service account key play-publish.py uses (PLAY_SA_KEY or
          ~/.secrets/homedesigner-play-sa.json), read-only on the Play bulk-report
          bucket: installs overview (device installs/uninstalls, active devices),
          store_performance country report (listing visitors, acquisitions,
          conversion) and, if the account can read it, the sales report (purchase
          count and charged amount per day and currency, purchases by country).
  ads     Google Ads, read-only, through the google-ads-mcp tool environment the team's
          Ads tools already use (same service account login; GOOGLE_ADS_PY overrides the
          interpreter path): spend, clicks, impressions and conversions per UTC day for
          the last 30 days, plus totals per campaign. In this account every conversion
          is the HomeDesigner Android install action. Money in the account currency.

Upload secret: the file named by --secret-file or OWNER_SNAPSHOT_SECRET_FILE
(default %USERPROFILE%\\.secrets\\hd-owner-snapshot-secret.txt). The same value
is the worker secret OWNER_SNAPSHOT_SECRET. It is never taken on the command
line and never printed.

Needs: python -m pip install --user requests google-auth
"""
import argparse
import csv
import datetime as dt
import hashlib
import hmac
import importlib.util
import io
import json
import os
import re
import sys
import time
import zipfile
from collections import defaultdict
from urllib.parse import quote

HERE = os.path.dirname(os.path.abspath(__file__))
SECRETS = os.path.join(os.path.expanduser('~'), '.secrets')
STRIPE_KEY_FILE = os.path.join(SECRETS, 'stripe-readonly-key.txt')
DEFAULT_SECRET_FILE = os.path.join(SECRETS, 'hd-owner-snapshot-secret.txt')
DEFAULT_URL = 'https://homedesigner-sync.nathanjoppich.workers.dev/v1/owner/snapshot'
PLAY_BUCKET = 'pubsite_prod_5546882976912831580'
DAYS = 30
MAX_BYTES = 64 * 1024
# The worker refuses any key matching this; checked here first so a refusal never surprises.
FORBIDDEN_KEY = re.compile(r'install|email|order|buyer|customer', re.I)


def read_secret(path):
    with open(path, encoding='utf-8') as f:
        value = f.read().strip()
    if not value:
        raise SystemExit('Empty secret file: %s' % path)
    return value


def safe_error(exc):
    """An error message without anything that could be a key or a URL query."""
    text = '%s: %s' % (type(exc).__name__, exc)
    text = re.sub(r'(sk|rk|pk|whsec)_[A-Za-z0-9_]+', '[redacted]', text)
    return text[:200]


def day_of(ts):
    return dt.datetime.fromtimestamp(ts, dt.timezone.utc).strftime('%Y-%m-%d')


# ---- Stripe ----------------------------------------------------------------
def stripe_totals(since):
    import requests
    key = read_secret(STRIPE_KEY_FILE)
    days = defaultdict(lambda: {'gross': 0, 'refunded': 0, 'fees': 0, 'net': 0, 'charges': 0})
    countries = defaultdict(int)
    params = {'limit': 100, 'created[gte]': int(since), 'expand[]': 'data.balance_transaction'}
    pages = 0
    while True:
        r = requests.get('https://api.stripe.com/v1/charges', params=params, auth=(key, ''), timeout=60)
        if r.status_code != 200:
            raise RuntimeError('Stripe answered %d' % r.status_code)
        page = r.json()
        for c in page.get('data', []):
            if c.get('status') != 'succeeded' or not c.get('paid'):
                continue
            bt = c.get('balance_transaction') if isinstance(c.get('balance_transaction'), dict) else None
            # Gross in the charge currency; fees and net in the settlement currency.
            g = days[(day_of(c['created']), c.get('currency', '?'))]
            g['gross'] += int(c.get('amount') or 0)
            g['refunded'] += int(c.get('amount_refunded') or 0)
            g['charges'] += 1
            if bt:
                s = days[(day_of(c['created']), bt.get('currency', '?'))]
                s['fees'] += int(bt.get('fee') or 0)
                s['net'] += int(bt.get('net') or 0)
            card = ((c.get('payment_method_details') or {}).get('card') or {})
            countries[card.get('country') or 'unknown'] += 1
        pages += 1
        if not page.get('has_more') or not page.get('data') or pages >= 50:
            break
        params['starting_after'] = page['data'][-1]['id']
    return {
        'unit': 'minor currency units (cents); gross/refunded in charge currency, fees/net in settlement currency',
        'days': [dict(date=d, currency=cur, **v) for (d, cur), v in sorted(days.items())],
        'chargesByCardCountry': dict(sorted(countries.items(), key=lambda kv: -kv[1])),
    }


# ---- Google Play -----------------------------------------------------------
def play_publish():
    sys.dont_write_bytecode = True  # no __pycache__ left in tools/
    spec = importlib.util.spec_from_file_location('play_publish', os.path.join(HERE, 'play-publish.py'))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)  # import only: main() is behind __name__ == '__main__'
    return module


def play_session():
    from google.auth.transport.requests import AuthorizedSession
    from google.oauth2 import service_account
    pp = play_publish()
    if not os.path.exists(pp.KEY):
        raise RuntimeError('no Play service account key (set PLAY_SA_KEY)')
    creds = service_account.Credentials.from_service_account_file(
        pp.KEY, scopes=['https://www.googleapis.com/auth/devstorage.read_only'])
    return AuthorizedSession(creds), pp.PACKAGE


def gcs_get(session, name):
    url = 'https://storage.googleapis.com/storage/v1/b/%s/o/%s' % (PLAY_BUCKET, quote(name, safe=''))
    r = session.get(url, params={'alt': 'media'}, timeout=120)
    if r.status_code == 404:
        return None
    if r.status_code != 200:
        raise RuntimeError('%s answered %d' % (name.split('/')[0], r.status_code))
    return r.content


def csv_rows(data):
    for enc in ('utf-16', 'utf-8-sig', 'latin-1'):
        try:
            text = data.decode(enc)
            break
        except UnicodeError:
            continue
    return list(csv.DictReader(io.StringIO(text)))


def num(value):
    try:
        return float(str(value).replace(',', '').strip() or 0)
    except ValueError:
        return 0.0


def months_covering(since_day):
    today = dt.datetime.now(dt.timezone.utc).date()
    out, d = [], since_day.replace(day=1)
    while d <= today:
        out.append(d.strftime('%Y%m'))
        d = (d.replace(day=28) + dt.timedelta(days=4)).replace(day=1)
    return out


def play_totals(since):
    session, package = play_session()
    since_day = dt.datetime.fromtimestamp(since, dt.timezone.utc).date()
    first = since_day.isoformat()
    days = defaultdict(dict)
    sales_days = defaultdict(lambda: {'purchases': 0, 'refunds': 0, 'charged': 0.0})
    sales_countries = defaultdict(int)
    notes = []
    for month in months_covering(since_day):
        data = gcs_get(session, 'stats/installs/installs_%s_%s_overview.csv' % (package, month))
        for row in csv_rows(data) if data else []:
            if row.get('Date', '') < first:
                continue
            days[row['Date']].update({
                'newDevices': int(num(row.get('Daily Device Installs'))),
                'lostDevices': int(num(row.get('Daily Device Uninstalls'))),
                'newUsers': int(num(row.get('Daily User Installs'))),
                'lostUsers': int(num(row.get('Daily User Uninstalls'))),
                'activeDevices': int(num(row.get('Active Device Installs'))),
            })
        data = gcs_get(session, 'stats/store_performance/store_performance_%s_%s_country.csv' % (package, month))
        listing = defaultdict(lambda: [0.0, 0.0])
        for row in csv_rows(data) if data else []:
            if row.get('Date', '') < first:
                continue
            listing[row['Date']][0] += num(row.get('Store listing visitors'))
            listing[row['Date']][1] += num(row.get('Store listing acquisitions'))
        for d, (visitors, acquisitions) in listing.items():
            days[d].update({
                'listingVisitors': int(visitors),
                'listingAcquisitions': int(acquisitions),
                'listingConversion': round(acquisitions / visitors, 4) if visitors else None,
            })
        try:
            data = gcs_get(session, 'sales/salesreport_%s.zip' % month)
        except RuntimeError as exc:
            notes.append('sales report unavailable (%s)' % exc)
            data = None
        if data:
            z = zipfile.ZipFile(io.BytesIO(data))
            for name in z.namelist():
                for row in csv_rows(z.read(name)):
                    if row.get('Package ID') != package:
                        continue
                    d = (row.get('Order Charged Date') or '')[:10]
                    if d < first:
                        continue
                    key = (d, (row.get('Currency of Sale') or '?').upper())
                    status = (row.get('Financial Status') or '').lower()
                    if 'refund' in status:
                        sales_days[key]['refunds'] += 1
                        continue
                    sales_days[key]['purchases'] += 1
                    sales_days[key]['charged'] += num(row.get('Charged Amount'))
                    sales_countries[row.get('Country of Buyer') or 'unknown'] += 1
    return {
        'days': [dict(date=d, **v) for d, v in sorted(days.items())],
        'sales': {
            'unit': 'major currency units, as charged (Play sales report; tax included where Play includes it)',
            'days': [dict(date=d, currency=cur, purchases=v['purchases'], refunds=v['refunds'],
                          charged=round(v['charged'], 2)) for (d, cur), v in sorted(sales_days.items())],
            'purchasesByCountry': dict(sorted(sales_countries.items(), key=lambda kv: -kv[1])),
        },
        'notes': notes,
    }


# ---- Google Ads -------------------------------------------------------------
ADS_CUSTOMER = '3612076078'
ADS_PROJECT = 'homedesigner-502819'
ADS_SA_KEY = os.path.join(SECRETS, 'homedesigner-play-sa.json')
# Runs inside the google-ads-mcp environment (it has the google-ads library and the login).
# Read-only: GoogleAdsService.search only answers questions. Prints one JSON object.
ADS_QUERY_SCRIPT = r"""
import json, sys
req = json.loads(sys.stdin.read())
try:
    from ads_mcp import utils
    client = utils.get_googleads_client()
    svc = client.get_service('GoogleAdsService')
    def rows(query):
        # The same call shape as the google-ads-mcp search tool (search_stream + this parameter).
        for batch in svc.search_stream(customer_id=req['customer'], query=query + ' PARAMETERS omit_unselected_resource_names=true'):
            yield from batch.results
    cur = 'EUR'
    for r in rows('SELECT customer.currency_code FROM customer'):
        cur = r.customer.currency_code or cur
    q = ("SELECT segments.date, campaign.name, metrics.cost_micros, metrics.clicks, "
         "metrics.impressions, metrics.conversions FROM campaign "
         "WHERE segments.date BETWEEN '%s' AND '%s' AND metrics.impressions > 0" % (req['since'], req['until']))
    out = [[r.segments.date, r.campaign.name, r.metrics.cost_micros, r.metrics.clicks,
            r.metrics.impressions, r.metrics.conversions] for r in rows(q)]
    print(json.dumps({'currency': cur, 'rows': out}))
except Exception as exc:
    try:
        from google.ads.googleads.errors import GoogleAdsException
        if isinstance(exc, GoogleAdsException):
            exc = RuntimeError('; '.join(e.message for e in exc.failure.errors)[:200])
    except Exception:
        pass
    print(json.dumps({'error': '%s: %s' % (type(exc).__name__, str(exc)[:200])}))
"""


def ads_python():
    override = os.environ.get('GOOGLE_ADS_PY')
    if override:
        return override
    appdata = os.environ.get('APPDATA') or os.path.join(os.path.expanduser('~'), 'AppData', 'Roaming')
    return os.path.join(appdata, 'uv', 'tools', 'google-ads-mcp', 'Scripts', 'python.exe')


def ads_totals(since):
    import subprocess
    py = ads_python()
    if not os.path.exists(py):
        raise RuntimeError('google-ads-mcp tool environment not found (set GOOGLE_ADS_PY)')
    since_day = dt.datetime.fromtimestamp(since, dt.timezone.utc).date().isoformat()
    env = {k: v for k, v in os.environ.items() if not k.upper().startswith(('ANTHROPIC', 'CLAUDE'))}
    env.update(GOOGLE_APPLICATION_CREDENTIALS=ADS_SA_KEY, GOOGLE_CLOUD_PROJECT=ADS_PROJECT, PYTHONIOENCODING='utf-8')
    p = subprocess.run([py, '-c', ADS_QUERY_SCRIPT], input=json.dumps({'customer': ADS_CUSTOMER, 'since': since_day, 'until': dt.datetime.now(dt.timezone.utc).date().isoformat()}),
                       capture_output=True, text=True, encoding='utf-8', timeout=180, env=env)
    lines = [ln for ln in (p.stdout or '').splitlines() if ln.startswith('{')]
    if not lines:
        raise RuntimeError('Google Ads query gave no answer (exit %d)' % p.returncode)
    out = json.loads(lines[-1])
    if out.get('error'):
        raise RuntimeError(out['error'])
    days = defaultdict(lambda: {'cost': 0.0, 'clicks': 0, 'impressions': 0, 'conversions': 0.0})
    campaigns = defaultdict(lambda: {'cost': 0.0, 'conversions': 0.0})
    for date, name, cost_micros, clicks, impressions, conversions in out['rows']:
        d = days[date]
        d['cost'] += cost_micros / 1e6
        d['clicks'] += int(clicks)
        d['impressions'] += int(impressions)
        d['conversions'] += float(conversions)
        c = campaigns[name]
        c['cost'] += cost_micros / 1e6
        c['conversions'] += float(conversions)
    return {
        'currency': out.get('currency') or 'EUR',
        'unit': 'account currency; conversions = the HomeDesigner Android install action',
        'days': [dict(date=d, cost=round(v['cost'], 2), clicks=v['clicks'], impressions=v['impressions'],
                      conversions=round(v['conversions'], 1)) for d, v in sorted(days.items())],
        'campaigns': [dict(name=n, cost=round(v['cost'], 2), conversions=round(v['conversions'], 1))
                      for n, v in sorted(campaigns.items(), key=lambda kv: -kv[1]['cost'])],
    }


# ---- Snapshot --------------------------------------------------------------
def forbidden_keys(value, path=''):
    if isinstance(value, dict):
        for k, v in value.items():
            if FORBIDDEN_KEY.search(str(k)):
                yield path + '.' + str(k)
            yield from forbidden_keys(v, path + '.' + str(k))
    elif isinstance(value, list):
        for i, v in enumerate(value):
            yield from forbidden_keys(v, '%s[%d]' % (path, i))


def build_snapshot():
    since = time.time() - DAYS * 86400
    snapshot = {'generatedAt': dt.datetime.now(dt.timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ'), 'days': DAYS}
    for name, fn in (('stripe', stripe_totals), ('play', play_totals), ('ads', ads_totals)):
        try:
            snapshot[name] = fn(since)
        except Exception as exc:  # one source failing must not stop the others
            snapshot[name] = {'error': safe_error(exc)}
    return snapshot


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n\n')[0])
    ap.add_argument('--send', action='store_true', help='sign and upload (default: dry run, print only)')
    ap.add_argument('--secret-file', default=os.environ.get('OWNER_SNAPSHOT_SECRET_FILE') or DEFAULT_SECRET_FILE,
                    help='file holding the upload secret (never the secret itself)')
    ap.add_argument('--url', default=os.environ.get('OWNER_SNAPSHOT_URL') or DEFAULT_URL)
    args = ap.parse_args()

    snapshot = build_snapshot()
    bad = list(forbidden_keys(snapshot))
    if bad:
        raise SystemExit('Refusing: snapshot has keys the worker forbids: %s' % ', '.join(bad))
    body = json.dumps(snapshot, separators=(',', ':'), sort_keys=True).encode('utf-8')
    if len(body) > MAX_BYTES:
        raise SystemExit('Refusing: snapshot is %d bytes (limit %d)' % (len(body), MAX_BYTES))

    if not args.send:
        print(json.dumps(snapshot, indent=2, sort_keys=True))
        print('\nDry run: %d bytes, not sent. Add --send to upload.' % len(body), file=sys.stderr)
        return

    import requests
    secret = read_secret(args.secret_file)
    ts = str(int(time.time()))
    signature = hmac.new(secret.encode('utf-8'), ts.encode('ascii') + b'.' + body, hashlib.sha256).hexdigest()
    r = requests.post(args.url, data=body, timeout=60, headers={
        'Content-Type': 'application/json', 'x-owner-ts': ts, 'x-owner-signature': signature,
    })
    if r.status_code == 200:
        print('Uploaded snapshot (%d bytes).' % len(body))
    else:
        # The worker answers 404 for every refusal on purpose; see src/owner.ts.
        raise SystemExit('Upload refused: HTTP %d (wrong secret, clock skew over 10 min, or OWNER_SNAPSHOT_SECRET unset)'
                         % r.status_code)


if __name__ == '__main__':
    main()
