"""After an update the sends that are running start again, so the leads still queued get the new wording."""
import fcntl
import os
import subprocess
import sys
import threading
import time

import pytest

from outreach import clock, config, db, sender


def test_a_send_stops_between_emails_when_asked(con, settings, fake_clock):
    run = sender.SendRun(con, settings, only="inbox1")
    assert not run.restart_asked()
    db.set_state(con, "restart:inbox1", "new version")
    assert run.restart_asked()
    with pytest.raises(sender.Restart):
        run.sleep_until(clock.now())
    assert not sender.SendRun(con, settings, only="inbox1").restart_asked()   # the new run starts from here


def test_the_lock_says_it_can_restart_by_itself(project):
    with sender.Lock("send-inbox1"):
        lines = config.path("data", "send-inbox1.lock").read_text().split()
        assert lines == [str(os.getpid()), sender.RESTARTABLE]


def test_restart_running_restarts_this_version_between_emails(project, con, settings, monkeypatch):
    monkeypatch.setattr(config, "load_settings", lambda *a, **k: settings)
    started = []
    monkeypatch.setattr(sender, "spawn", lambda key, fast=False: started.append(key) or True)
    held = threading.Event()

    def running_send():  # stands in for an inbox's send: it stops when its restart token changes
        c = db.connect()
        with sender.Lock("send-inbox1"):
            token = sender.restart_token(c, "inbox1")
            held.set()
            while sender.restart_token(c, "inbox1") == token:
                time.sleep(0.05)
        c.close()

    t = threading.Thread(target=running_send)
    t.start()
    held.wait(5)
    assert sender.restart_running(con, log=lambda *a: None, wait=10) == ["inbox1"] and started == ["inbox1"]
    t.join(5)


def test_restart_running_stops_an_older_send_with_ctrl_c(project, con, settings, monkeypatch):
    monkeypatch.setattr(config, "load_settings", lambda *a, **k: settings)
    started = []
    monkeypatch.setattr(sender, "spawn", lambda key, fast=False: started.append(key) or True)
    path = config.path("data", "send-inbox1.lock")
    old = ("import fcntl, os, sys, time\n"
           "f = open(sys.argv[1], 'w'); fcntl.flock(f, fcntl.LOCK_EX | fcntl.LOCK_NB)\n"
           "f.write(str(os.getpid())); f.flush(); print('ready', flush=True)\n"
           "time.sleep(60)\n")   # an older version's lock: just the pid, and Ctrl+C stops it
    p = subprocess.Popen([sys.executable, "-c", old, str(path)], stdout=subprocess.PIPE, text=True)
    assert p.stdout.readline().strip() == "ready"
    assert sender.restart_running(con, log=lambda *a: None, wait=10) == ["inbox1"] and started == ["inbox1"]
    p.wait(5)
    with open(path, "a") as f:
        fcntl.flock(f, fcntl.LOCK_EX | fcntl.LOCK_NB)   # free again


def test_nothing_running_means_nothing_to_restart(project, con, settings, monkeypatch):
    monkeypatch.setattr(config, "load_settings", lambda *a, **k: settings)
    monkeypatch.setattr(sender, "spawn", lambda key, fast=False: pytest.fail("nothing was sending"))
    assert sender.restart_running(con, log=lambda *a: None) == []
