import os
import datetime
import asyncio
from typing import Optional
from zoneinfo import ZoneInfo
from apscheduler.schedulers.background import BackgroundScheduler
from apscheduler.triggers.cron import CronTrigger
from apscheduler.triggers.date import DateTrigger
from sqlalchemy.orm import Session

from app.config import settings
from app.database import SessionLocal, backup_sqlite_database
from app.runtime_config import get_monday_schedule_time, is_monday_catchup_enabled
from app.services.statement_service import StatementService
from app.models.models import AutomationJob, FestivalGreeting, SystemNotification

scheduler = BackgroundScheduler(timezone=settings.TIMEZONE)

def run_async_in_sync(async_func, *args, **kwargs):
    loop = asyncio.new_event_loop()
    asyncio.set_event_loop(loop)
    try:
        return loop.run_until_complete(async_func(*args, **kwargs))
    finally:
        loop.close()

def scheduled_monday_statements():
    print("[SCHEDULER] Running scheduled Monday weekly statements...")
    db = SessionLocal()
    try:
        result = run_async_in_sync(
            StatementService.execute_weekly_statements,
            db,
            dry_run=False,
            force=False,
            triggered_by_username="APScheduler (Monday Auto)"
        )
        print(f"[SCHEDULER] Monday run result: {result}")
    except Exception as e:
        print(f"[SCHEDULER ERROR] Monday statement job failed: {e}")
    finally:
        db.close()

def catchup_monday_if_missed(
    db: Optional[Session] = None,
    reference_ist: Optional[datetime.datetime] = None,
) -> dict:
    """
    If a Windows Office PC or laptop was powered off at 10:00 AM Monday and started
    later that same Monday (before 9:00 PM IST), catch up the missed weekly dispatch once.
    """
    owns_session = db is None
    session = db or SessionLocal()
    try:
        if not is_monday_catchup_enabled(session):
            return {"triggered": False, "reason": "catchup_disabled"}

        ist_now = reference_ist or datetime.datetime.now(ZoneInfo(settings.TIMEZONE)).replace(tzinfo=None)
        if ist_now.weekday() != 0:
            return {"triggered": False, "reason": "not_monday"}

        sched_hour, sched_minute = get_monday_schedule_time(session)
        scheduled_dt = ist_now.replace(hour=sched_hour, minute=sched_minute, second=0, microsecond=0)
        cutoff_dt = ist_now.replace(hour=21, minute=0, second=0, microsecond=0)

        if ist_now < scheduled_dt or ist_now >= cutoff_dt:
            return {"triggered": False, "reason": "outside_monday_window"}

        year, week, _ = ist_now.isocalendar()
        job_tag = f"WEEKLY_STATEMENT_W{year}_{week}"
        already_completed = session.query(AutomationJob).filter(
            AutomationJob.job_name == job_tag,
            AutomationJob.status == "COMPLETED"
        ).first()
        if already_completed:
            return {"triggered": False, "reason": "already_completed"}

        freshness = StatementService.get_data_freshness(session)
        if freshness["is_stale"]:
            return {"triggered": False, "reason": "stale_data"}

        print(f"[SCHEDULER] Missed Monday {sched_hour:02d}:{sched_minute:02d} window detected — running automatic catch-up...")
        result = run_async_in_sync(
            StatementService.execute_weekly_statements,
            session,
            dry_run=False,
            force=False,
            triggered_by_username="APScheduler (Monday Catch-Up)"
        )
        return {"triggered": True, "result": result}
    except Exception as e:
        print(f"[SCHEDULER ERROR] Monday catch-up check failed: {e}")
        return {"triggered": False, "reason": str(e)}
    finally:
        if owns_session:
            session.close()

def run_daily_backup():
    try:
        backup_path = backup_sqlite_database(keep_last=14)
        if backup_path:
            print(f"[BACKUP] Online SQLite backup saved: {backup_path}")
    except Exception as e:
        print(f"[BACKUP ERROR] Daily SQLite backup failed: {e}")

def check_and_send_festival_greetings():
    db = SessionLocal()
    try:
        now = datetime.datetime.now(ZoneInfo(settings.TIMEZONE)).replace(tzinfo=None)
        today = now.date()
        current_time_str = now.strftime("%H:%M")
        
        # Check active scheduled festivals for today
        festivals = db.query(FestivalGreeting).filter(
            FestivalGreeting.is_active == True,
            FestivalGreeting.status == "SCHEDULED"
        ).all()

        for f in festivals:
            if f.festival_date.date() <= today and f.scheduled_time <= current_time_str:
                print(f"[SCHEDULER] Triggering festival dispatch for '{f.name}'...")
                from app.services.festival_service import FestivalService
                from app.models.models import User
                system_user = db.query(User).first()
                run_async_in_sync(FestivalService.dispatch_festival_greeting, db, f.id, system_user)
    except Exception as e:
        print(f"[SCHEDULER ERROR] Festival check failed: {e}")
    finally:
        db.close()

def check_data_freshness_daily():
    db = SessionLocal()
    try:
        freshness = StatementService.get_data_freshness(db)
        if freshness["is_stale"]:
            db.add(SystemNotification(
                recipient_role="ALL",
                title="Tally Accounting Data Stale",
                message=f"Reminder: Tally data has not been updated in {freshness['days_since_import']} days. Please upload latest Tally export.",
                category="TALLY",
                is_read=False
            ))
            db.commit()
    except Exception as e:
        print(f"[SCHEDULER ERROR] Freshness check failed: {e}")
    finally:
        db.close()

def reschedule_monday_job(hour: int, minute: int):
    if scheduler.running and scheduler.get_job("weekly_monday_statement"):
        scheduler.reschedule_job(
            "weekly_monday_statement",
            trigger=CronTrigger(
                day_of_week="mon",
                hour=hour,
                minute=minute,
                timezone=settings.TIMEZONE
            )
        )
        print(f"[SCHEDULER] Rescheduled Monday automation to {hour:02d}:{minute:02d} {settings.TIMEZONE}")


def start_scheduler():
    if not scheduler.running:
        db = SessionLocal()
        try:
            sched_hour, sched_minute = get_monday_schedule_time(db)
        finally:
            db.close()

        # Schedule Monday weekly statement (1h grace window so minor restarts don't drop it)
        scheduler.add_job(
            scheduled_monday_statements,
            trigger=CronTrigger(
                day_of_week="mon",
                hour=sched_hour,
                minute=sched_minute,
                timezone=settings.TIMEZONE
            ),
            id="weekly_monday_statement",
            misfire_grace_time=3600,
            coalesce=True,
            replace_existing=True
        )

        # Schedule Hourly Festival Checker
        scheduler.add_job(
            check_and_send_festival_greetings,
            trigger=CronTrigger(minute=0, timezone=settings.TIMEZONE),
            id="hourly_festival_check",
            misfire_grace_time=1800,
            coalesce=True,
            replace_existing=True
        )

        # Schedule Daily Freshness Checker (9:00 AM)
        scheduler.add_job(
            check_data_freshness_daily,
            trigger=CronTrigger(hour=9, minute=0, timezone=settings.TIMEZONE),
            id="daily_freshness_check",
            misfire_grace_time=3600,
            coalesce=True,
            replace_existing=True
        )

        # Daily WAL-safe local SQLite backup (2:00 AM IST)
        scheduler.add_job(
            run_daily_backup,
            trigger=CronTrigger(hour=2, minute=0, timezone=settings.TIMEZONE),
            id="daily_sqlite_backup",
            misfire_grace_time=43200,
            coalesce=True,
            replace_existing=True
        )

        # Non-blocking catch-up check shortly after startup for PCs booted late on Monday
        if "PYTEST_CURRENT_TEST" not in os.environ:
            run_at = datetime.datetime.now(ZoneInfo(settings.TIMEZONE)) + datetime.timedelta(seconds=15)
            scheduler.add_job(
                catchup_monday_if_missed,
                trigger=DateTrigger(run_date=run_at, timezone=settings.TIMEZONE),
                id="startup_monday_catchup",
                replace_existing=True
            )

        scheduler.start()
        print(f"[INFO] Background Scheduler started ({sched_hour:02d}:{sched_minute:02d} Mon {settings.TIMEZONE})")

def stop_scheduler():
    if scheduler.running:
        scheduler.shutdown()
        print("[INFO] Background Scheduler stopped.")

def get_scheduler_status():
    jobs = []
    if scheduler.running:
        for job in scheduler.get_jobs():
            jobs.append({
                "id": job.id,
                "name": job.name,
                "next_run_time": job.next_run_time.isoformat() if job.next_run_time else None
            })
    return {
        "is_running": scheduler.running,
        "timezone": str(scheduler.timezone),
        "scheduled_jobs": jobs
    }
