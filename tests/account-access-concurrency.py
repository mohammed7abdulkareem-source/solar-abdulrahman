"""Two-session pricing races in a disposable LOCAL PostgreSQL clone only.

Never opens a network database connection. The source database is only used as
a clone template, and the clone is dropped in finally even after a failed test.

Requires V4.5 migrations and stubbed delivery functions on a local database.
Configure SOLAR_PRICING_SOURCE_DB, SOLAR_PRICING_POSTGRES_CONTAINER and
SOLAR_PRICING_CONCURRENCY_RESULTS. Docker uses the local Unix socket.
Example: python tests/account-access-concurrency.py
"""
import json
import os
import re
import select
import subprocess
import time
import uuid
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

SOURCE = os.environ.get("SOLAR_PRICING_SOURCE_DB", "solar_v45_access_browser")
assert re.fullmatch(r"solar_[a-z0-9_]+_browser", SOURCE), "Only a named local solar test database is allowed"
CLONE = "solar_wp_concurrency_" + uuid.uuid4().hex[:10]
OUT = Path(os.environ.get("SOLAR_PRICING_CONCURRENCY_RESULTS", "/tmp/solar-account-access-concurrency-results.json"))
CONTAINER = os.environ.get("SOLAR_PRICING_POSTGRES_CONTAINER", "solar-customers-postgres")
assert re.fullmatch(r"[a-zA-Z0-9][a-zA-Z0-9_.-]*", CONTAINER), "Invalid local Docker container name"
ENV = {k: v for k, v in os.environ.items() if k not in (
    "DOCKER_HOST", "DOCKER_CONTEXT", "DOCKER_TLS", "DOCKER_TLS_VERIFY", "DOCKER_CERT_PATH")}
BASE = ["docker", "--host=unix:///var/run/docker.sock", "exec", "-i",
        CONTAINER, "psql", "-X", "-U", "postgres", "-At",
        "-v", "ON_ERROR_STOP=1", "-v", "VERBOSITY=verbose"]
ADMIN = "00000000-0000-0000-0000-000000410011"
MANAGER = "00000000-0000-0000-0000-000000410012"
SELLER = "00000000-0000-0000-0000-000000410013"
PRODUCT = -410011
sessions = []
results = []


def quote(value):
    return "'" + str(value).replace("'", "''") + "'"


def sql(query, database=CLONE, check=True):
    response = subprocess.run(BASE + ["-d", database], input=query, text=True,
                              capture_output=True, env=ENV, timeout=30)
    if check and response.returncode:
        raise AssertionError(response.stderr.strip())
    return response


def scalar(query):
    return sql(query).stdout.strip().splitlines()[-1]


def as_actor(actor, query):
    return "begin;set local role authenticated;select set_config('request.jwt.claim.sub'," + quote(actor) + ",true);" + query + ";commit;"


def call(action, nonce, payload):
    return "select public.solar_wholesale_pricing(" + ",".join((quote(action), quote(nonce), quote(json.dumps(payload)) + "::jsonb")) + ")"


def wait_ready(session):
    until = time.monotonic() + 10
    # Read raw descriptors: TextIO buffering could hide another ready line.
    received = b""
    while time.monotonic() < until:
        if session.poll() is not None:
            raise AssertionError("First session stopped: " + session.stderr.read().decode())
        readable, _, _ = select.select([session.stdout], [], [], 0.2)
        if readable:
            received += os.read(session.stdout.fileno(), 8192)
            if b"WP_LOCK_HELD" in received:
                return
    raise AssertionError("First session did not announce its lock")


def concurrent_stale(name, winner_query, loser_query, loser_actor=MANAGER, expected_code="PT409"):
    application = "wp_" + name + "_loser"
    session = subprocess.Popen(BASE + ["-d", CLONE], stdin=subprocess.PIPE,
                               stdout=subprocess.PIPE, stderr=subprocess.PIPE, env=ENV)
    sessions.append(session)
    session.stdin.write(("begin;set local role authenticated;select set_config('request.jwt.claim.sub'," + quote(ADMIN) + ",true);"
                         + winner_query + ";select 'WP_LOCK_HELD';\n").encode())
    session.stdin.flush()
    wait_ready(session)
    with ThreadPoolExecutor(max_workers=1) as pool:
        future = pool.submit(sql, "set application_name=" + quote(application) + ";" + as_actor(loser_actor, loser_query), CLONE, False)
        blocked = False
        until = time.monotonic() + 8
        while time.monotonic() < until:
            blocked = scalar("select exists(select 1 from pg_stat_activity where datname=current_database() and application_name="
                             + quote(application) + " and wait_event_type='Lock');") == "t"
            if blocked:
                break
            if future.done():
                raise AssertionError("Second session did not wait for the shared lock: " + future.result().stderr)
            time.sleep(0.05)
        assert blocked, "Could not observe the second session waiting on the pricing lock"
        session.stdin.write(b"commit;\\q\n")
        session.stdin.flush()
        stdout, stderr = session.communicate(timeout=15)
        assert session.returncode == 0, stderr.decode()
        loser = future.result(timeout=15)
    assert loser.returncode != 0 and expected_code in loser.stderr, loser.stderr
    return {"case": name, "observedConcurrentLockWait": True, "loserSqlstate": expected_code}


def product_state():
    return json.loads(scalar("select jsonb_build_object('price',minimum_price,'revision',revision)from solar_private.wholesale_product_prices where product_id=" + str(PRODUCT)))


def financial_fingerprint():
    return scalar("""select md5(jsonb_build_object(
      'product',(select jsonb_build_array(qty,cost,cost_basis,costing_revision)from products where id=-410011),
      'stock',(select jsonb_agg(to_jsonb(s)order by warehouse_id)from solar_private.warehouse_stocks s where product_id=-410011),
      'sales',(select jsonb_agg(to_jsonb(t)order by id)from transactions t where created_by='00000000-0000-0000-0000-000000410013'),
      'requests',(select jsonb_agg(to_jsonb(r)order by request_id)from solar_private.invoice_requests r where user_id='00000000-0000-0000-0000-000000410013'))::text);""")



def profile():
    return json.loads(scalar("select solar_private.staff_wizard_user(" + quote(SELLER) + ")"))


def finalize(permissions, scope=None, actor=ADMIN):
    payload = {"user_id": SELLER, "token": profile()["token"], "active": True, "role": "user",
               "permissions": permissions, "warehouse": scope}
    # This RPC is restricted to the trusted account management service.
    return "reset role;select public.solar_admin_user_wizard(" + quote(actor) + ",'finalize',gen_random_uuid()," + quote(json.dumps(payload)) + "::jsonb)"


def sale(legacy=False):
    payload = {"kind": "sale", "partyId": PRODUCT, "party": "عميل سباق الأسعار", "warehouseId": 1,
               "mode": "credit", "items": [{"id": PRODUCT, "qty": 1, "price": 900}],
               "wholesaleTier": "trade" if profile()["permissions"].get("tradeWholesale") else "wholesale"}
    if not legacy:
        payload["accessRevision"] = int(scalar("select access_revision from profiles where id=" + quote(SELLER)))
    return "select public.solar_invoice_save(gen_random_uuid()," + quote(json.dumps(payload)) + "::jsonb)"


def set_basis():
    token = scalar("select solar_private.profit_basis_user_state()->>'token'")
    body = {"token": token, "changes": [{"id": SELLER, "enabled": True}]}
    return "select public.solar_profit_basis_users('save',gen_random_uuid()," + quote(json.dumps(body)) + "::jsonb)"


created = False
try:
    sql('create database "' + CLONE + '" template "' + SOURCE + '";', "postgres")
    created = True
    assert scalar("select pg_get_functiondef('solar_private.wake_push()'::regprocedure) not like '%net.%'") == "t"
    assert scalar("select enabled from solar_private.wholesale_pricing_control where id") == "f", "Source fixture must have default disabled policy"
    sql("""begin;
      insert into profiles(id,display_name,is_admin,user_type,permissions)values
      ('00000000-0000-0000-0000-000000410011','مدير سباق الأسعار',true,'admin_staff','{}'),
      ('00000000-0000-0000-0000-000000410012','مسؤول سباق الأسعار',true,'admin_staff','{}'),
      ('00000000-0000-0000-0000-000000410013','بائع سباق الأسعار',false,'admin_staff','{"sale":true}');
      insert into products(id,code,name,qty,cost)values(-410011,'WP-RACE','مادة سباق الأسعار',20,100);
      insert into customers(id,name,customer_type,owner_id)values(-410011,'عميل سباق الأسعار','wholesale','00000000-0000-0000-0000-000000410013');
      commit;""")
    sql(as_actor(ADMIN, call("save", str(uuid.uuid4()), {"items": [{"productId": PRODUCT, "minPrice": 1000, "enabled": True, "expectedRevision": 0}]})))

    before = financial_fingerprint()
    # No artificial lock in the winner. Its own operation must hold the lock.
    revision = product_state()["revision"]
    def save_price(price):
        return call("save", str(uuid.uuid4()), {"items": [{"productId": PRODUCT, "minPrice": price,
                                                             "enabled": True, "expectedRevision": revision}]})

    results.append(concurrent_stale("price_revision", save_price(1100), save_price(1200)))
    assert product_state() == {"price": 1100, "revision": revision + 1}

    base = {"sale": True, "profit": True, "stock": True}
    results.append(concurrent_stale("same_account", finalize(base), finalize({"system": True}, actor=MANAGER)))
    assert profile()["permissions"]["sale"] and not profile()["permissions"].get("system")
    scope = profile()["warehouse"]
    scope["all"] = True
    results.append(concurrent_stale("warehouse", finalize(base, scope), sale(), SELLER))
    assert profile()["warehouse"]["all"]

    results.append(concurrent_stale("accounting_basis", set_basis(), sale(), SELLER))
    assert profile()["permissions"]["profitUsesWholesalePrice"]
    trade = dict(base, profitUsesWholesalePrice=True, tradeWholesale=True)
    results.append(concurrent_stale("price_list", finalize(trade), sale(legacy=True), SELLER))
    assert profile()["permissions"]["tradeWholesale"]

    results.append(concurrent_stale("withdraw_sale", finalize(dict(trade, sale=False)), sale(legacy=True), SELLER, "42501"))
    assert not profile()["permissions"]["sale"]
    # A second editor can have a current warehouse revision while his
    # account permissions are stale. No scope or transfer grants may leak in.
    warehouse_edit = {"userId": SELLER, "all": False, "ids": [1],
                      "accessRevision": int(scalar("select access_revision from profiles where id=" + quote(SELLER))),
                      "revision": int(scalar("select revision from solar_private.warehouse_access where user_id=" + quote(SELLER)))}
    update_scope = "select public.solar_inventory('access_save',gen_random_uuid()," + quote(json.dumps(warehouse_edit)) + "::jsonb)"
    results.append(concurrent_stale("warehouse_editor", finalize(dict(trade, sale=False, profit=False)), update_scope))
    assert profile()["warehouse"]["all"] and not profile()["permissions"]["profit"]
    assert before == financial_fingerprint(), "A conflicting save modified balances or stock"
    assert scalar("select count(*) from solar_private.account_access_log where target_id=" + quote(SELLER)) == "6"
    OUT.write_text(json.dumps({"pass": True, "source": SOURCE, "isolatedClone": CLONE, "cases": results}, indent=2))
    print("PASS", len(results), "concurrent edits against current grants, financial references and list prices")
finally:
    for session in sessions:
        if session.poll() is None:
            try:
                session.stdin.write(b"rollback;\\q\n")
                session.stdin.flush()
                session.communicate(timeout=5)
            except Exception:
                session.kill()
                session.communicate()
    if created:
        sql("select pg_terminate_backend(pid)from pg_stat_activity where datname=" + quote(CLONE) + " and pid<>pg_backend_pid();", "postgres")
        sql('drop database "' + CLONE + '";', "postgres")
