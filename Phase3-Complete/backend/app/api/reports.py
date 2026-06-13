"""
Employee Reports API Routes
"""
from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session
from sqlalchemy import func, and_
from datetime import datetime, date, timedelta
from typing import List, Optional
from app.core.database import get_db
from app.core.security import get_current_user
from app.models.user import User
from app.models.activity import AppUsage, IdleInterval
from app.models.presence import PresenceInterval
from app.models.browser_usage import BrowserUsage
from app.models.daily_summary import DailySummary
from app.schemas.reports import (
    DailySummaryResponse, TimelineResponse, TimelineBlock,
    AppUsageSummary, DomainUsageSummary, WeeklySummary
)

router = APIRouter()


def classify_app_productivity(app_name: str) -> str:
    """Classify an app as productive/unproductive/neutral based on its name."""
    name = app_name.lower()

    # Intercept YouTube/Video content in browser window titles
    if 'youtube' in name or 'youtu.be' in name:
        productive_keywords = [
            'tutorial', 'course', 'lecture', 'lesson', 'learn', 'learning', 'how to', 'how-to',
            'programming', 'coding', 'python', 'javascript', 'java', 'react', 'angular',
            'vue', 'node', 'django', 'flask', 'sql', 'database', 'algorithm', 'data structure',
            'machine learning', 'deep learning', 'ai ', 'artificial intelligence',
            'problem solving', 'solution', 'debug', 'fix', 'fixing', 'error', 'crash course',
            'full stack', 'backend', 'frontend', 'api', 'docker', 'kubernetes',
            'explained', 'guide', 'introduction to', 'getting started', 'for beginners',
            'project', 'build', 'develop', 'implement', 'engineering', 'developer',
            'azure', 'devops', 'bug', 'bugs', 'jira', 'confluence', 'github', 'gitlab',
            'setup', 'install', 'installation', 'solve', 'solving', 'resolved',
            'work', 'office', 'documentation', 'doc', 'docs', 'manual', 'reference',
            'architecture', 'system design', 'rest api', 'graphql', 'web', 'deployment'
        ]
        unproductive_keywords = [
            'song', 'music', 'movie', 'trailer', 'vlog', 'comedy', 'funny', 'prank',
            'gaming', 'gameplay', 'reaction', 'highlights', 'shorts', 'challenge',
            'entertainment', 'drama', 'romantic', 'horror', 'anime', 'cartoon',
            'show', 'episode', 'series', 'clip', 'tiktok', 'dance', 'singer', 'concert',
            'review', 'unboxing', 'parody', 'skit', 'podcast', 'game', 'stream',
            'pubg', 'gta', 'minecraft', 'call of duty', 'cod', 'fifa', 'fortnite',
            'reel', 'reels', 'shorts'
        ]
        for kw in productive_keywords:
            if kw in name:
                return 'productive'
        for kw in unproductive_keywords:
            if kw in name:
                return 'unproductive'
        return 'neutral'

    # Browser apps get 'neutral' here; their real productivity comes from BrowserUsage
    browser_patterns = ['chrome', 'firefox', 'edge', 'safari', 'opera', 'brave', 'internet explorer']
    if any(b in name for b in browser_patterns):
        return 'neutral'

    productive_patterns = [
        'code', 'visual studio', 'intellij', 'pycharm', 'webstorm', 'phpstorm',
        'android studio', 'xcode', 'eclipse', 'netbeans', 'sublime', 'atom',
        'notepad++', 'vim', 'emacs', 'terminal', 'powershell', 'cmd', 'bash', 'zsh',
        'word', 'excel', 'powerpoint', 'outlook', 'onenote', 'teams', 'slack', 'zoom',
        'figma', 'sketch', 'photoshop', 'illustrator', 'postman', 'docker',
        'git', 'github desktop', 'sourcetree', 'jira', 'notion', 'confluence',
        'electron', 'rider', 'clion', 'goland', 'cursor', 'zed', 'python', 'node',
    ]
    unproductive_patterns = [
        'game', 'steam', 'epic games', 'origin', 'spotify', 'vlc', 'media player',
        'netflix', 'twitch', 'tiktok', 'instagram', 'facebook',
    ]

    for pattern in productive_patterns:
        if pattern in name:
            return 'productive'
    for pattern in unproductive_patterns:
        if pattern in name:
            return 'unproductive'
    return 'neutral'


@router.get("/summary")
async def get_my_summary(
    target_date: Optional[date] = Query(default=None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    Get daily summary for current user
    """
    if target_date is None:
        target_date = date.today()
    
    # Try to get pre-computed summary
    summary = db.query(DailySummary).filter(
        DailySummary.user_id == current_user.id,
        DailySummary.date == target_date
    ).first()
    
    if summary:
        return DailySummaryResponse.model_validate(summary)
    
    # Compute summary on-the-fly
    # Adjust for PKT (UTC+5) offset
    start_dt = datetime.combine(target_date, datetime.min.time()) - timedelta(hours=5)
    end_dt = datetime.combine(target_date, datetime.max.time()) - timedelta(hours=5)
    
    # Get app usage
    app_time = db.query(func.sum(AppUsage.duration_sec)).filter(
        AppUsage.user_id == current_user.id,
        AppUsage.start_ts >= start_dt,
        AppUsage.end_ts <= end_dt
    ).scalar() or 0
    
    # Get idle time
    idle_time = db.query(func.sum(IdleInterval.duration_sec)).filter(
        IdleInterval.user_id == current_user.id,
        IdleInterval.start_ts >= start_dt,
        IdleInterval.end_ts <= end_dt
    ).scalar() or 0
    
    # Get presence times
    presence_times = db.query(
        PresenceInterval.state,
        func.sum(PresenceInterval.duration_sec)
    ).filter(
        PresenceInterval.user_id == current_user.id,
        PresenceInterval.start_ts >= start_dt,
        PresenceInterval.end_ts <= end_dt
    ).group_by(PresenceInterval.state).all()
    
    present_sec = 0
    absent_sec = 0
    camera_off_sec = 0
    for state, duration in presence_times:
        if state == "present":
            present_sec = duration or 0
        elif state == "absent":
            absent_sec = duration or 0
        elif state == "camera_off":
            camera_off_sec = duration or 0
    
    # Get productivity breakdown from app usage (classified by app name)
    app_productivity = db.query(
        AppUsage.app_name,
        func.sum(AppUsage.duration_sec).label('total')
    ).filter(
        AppUsage.user_id == current_user.id,
        AppUsage.start_ts >= start_dt,
        AppUsage.end_ts <= end_dt
    ).group_by(AppUsage.app_name).all()

    productive_sec = 0
    unproductive_sec = 0
    neutral_sec = 0
    for app_name, duration in app_productivity:
        label = classify_app_productivity(app_name)
        dur = duration or 0
        if label == 'productive':
            productive_sec += dur
        elif label == 'unproductive':
            unproductive_sec += dur
        else:
            neutral_sec += dur

    # Also add browser-usage-based productivity (when extension is active)
    # Browser apps are already 'neutral' in app classification, so this adds without double counting
    browser_productivity = db.query(
        BrowserUsage.label,
        func.sum(BrowserUsage.duration_sec)
    ).filter(
        BrowserUsage.user_id == current_user.id,
        BrowserUsage.start_ts >= start_dt,
        BrowserUsage.end_ts <= end_dt
    ).group_by(BrowserUsage.label).all()

    for label, duration in browser_productivity:
        if label == "productive":
            productive_sec += duration or 0
        elif label == "unproductive":
            unproductive_sec += duration or 0
        else:
            neutral_sec += duration or 0
    
    # Get all apps raw
    apps_raw = db.query(
        AppUsage.app_name,
        AppUsage.duration_sec
    ).filter(
        AppUsage.user_id == current_user.id,
        AppUsage.start_ts >= start_dt,
        AppUsage.end_ts <= end_dt
    ).all()

    aggregated_apps = {}
    for app_name, duration_sec in apps_raw:
        aggregated_apps[app_name] = aggregated_apps.get(app_name, 0) + (duration_sec or 0)

    top_apps = sorted(
        [{"app_name": name, "duration_sec": dur} for name, dur in aggregated_apps.items()],
        key=lambda x: x["duration_sec"],
        reverse=True
    )[:10]
    
    # Get top domains
    top_domains = db.query(
        BrowserUsage.domain,
        BrowserUsage.category,
        BrowserUsage.label,
        func.sum(BrowserUsage.duration_sec).label('total')
    ).filter(
        BrowserUsage.user_id == current_user.id,
        BrowserUsage.start_ts >= start_dt,
        BrowserUsage.end_ts <= end_dt
    ).group_by(
        BrowserUsage.domain,
        BrowserUsage.category,
        BrowserUsage.label
    ).order_by(func.sum(BrowserUsage.duration_sec).desc()).limit(10).all()
    
    return {
        "user_id": current_user.id,
        "date": target_date.isoformat(),
        "focus_sec": app_time,
        "idle_sec": idle_time,
        "present_sec": present_sec,
        "absent_sec": absent_sec,
        "camera_off_sec": camera_off_sec,
        "productive_sec": productive_sec,
        "unproductive_sec": unproductive_sec,
        "neutral_sec": neutral_sec,
        "top_apps": top_apps,
        "top_domains": [
            {"domain": d, "category": c, "label": l, "duration_sec": dur}
            for d, c, l, dur in top_domains
        ]
    }


@router.get("/timeline")
async def get_my_timeline(
    target_date: Optional[date] = Query(default=None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    Get timeline of activities for a day
    """
    if target_date is None:
        target_date = date.today()
    
    start_dt = datetime.combine(target_date, datetime.min.time()) - timedelta(hours=5)
    end_dt = datetime.combine(target_date, datetime.max.time()) - timedelta(hours=5)
    
    blocks = []
    
    # Get presence intervals
    presence = db.query(PresenceInterval).filter(
        PresenceInterval.user_id == current_user.id,
        PresenceInterval.start_ts >= start_dt,
        PresenceInterval.end_ts <= end_dt
    ).order_by(PresenceInterval.start_ts).all()
    
    for p in presence:
        blocks.append(TimelineBlock(
            type=p.state,
            start_ts=p.start_ts + timedelta(hours=5),
            end_ts=p.end_ts + timedelta(hours=5),
            duration_sec=p.duration_sec
        ))
    
    # Get idle intervals
    idles = db.query(IdleInterval).filter(
        IdleInterval.user_id == current_user.id,
        IdleInterval.start_ts >= start_dt,
        IdleInterval.end_ts <= end_dt
    ).order_by(IdleInterval.start_ts).all()
    
    for i in idles:
        blocks.append(TimelineBlock(
            type="idle",
            start_ts=i.start_ts + timedelta(hours=5),
            end_ts=i.end_ts + timedelta(hours=5),
            duration_sec=i.duration_sec
        ))
    
    # Get app usage (aggregated)
    apps = db.query(AppUsage).filter(
        AppUsage.user_id == current_user.id,
        AppUsage.start_ts >= start_dt,
        AppUsage.end_ts <= end_dt
    ).order_by(AppUsage.start_ts).all()
    
    for a in apps:
        blocks.append(TimelineBlock(
            type="app_usage",
            start_ts=a.start_ts + timedelta(hours=5),
            end_ts=a.end_ts + timedelta(hours=5),
            duration_sec=a.duration_sec,
            details={"app_name": a.app_name}
        ))
    
    # Sort by start time
    blocks.sort(key=lambda x: x.start_ts)
    
    return TimelineResponse(date=target_date, blocks=blocks)


@router.get("/weekly")
async def get_weekly_summary(
    week_offset: int = Query(default=0, description="0 = current week, -1 = last week"),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    Get weekly summary
    """
    today = date.today()
    # Get start of week (Monday)
    week_start = today - timedelta(days=today.weekday()) + timedelta(weeks=week_offset)
    week_end = week_start + timedelta(days=6)
    
    daily_summaries = []
    total_focus = 0
    total_idle = 0
    total_present = 0
    
    for i in range(7):
        day = week_start + timedelta(days=i)
        start_dt = datetime.combine(day, datetime.min.time()) - timedelta(hours=5)
        end_dt = datetime.combine(day, datetime.max.time()) - timedelta(hours=5)
        
        focus = db.query(func.sum(AppUsage.duration_sec)).filter(
            AppUsage.user_id == current_user.id,
            AppUsage.start_ts >= start_dt,
            AppUsage.end_ts <= end_dt
        ).scalar() or 0
        
        idle = db.query(func.sum(IdleInterval.duration_sec)).filter(
            IdleInterval.user_id == current_user.id,
            IdleInterval.start_ts >= start_dt,
            IdleInterval.end_ts <= end_dt
        ).scalar() or 0
        
        present = db.query(func.sum(PresenceInterval.duration_sec)).filter(
            PresenceInterval.user_id == current_user.id,
            PresenceInterval.state == "present",
            PresenceInterval.start_ts >= start_dt,
            PresenceInterval.end_ts <= end_dt
        ).scalar() or 0
        
        daily_summaries.append({
            "date": day.isoformat(),
            "focus_sec": focus,
            "idle_sec": idle,
            "present_sec": present
        })
        
        total_focus += focus
        total_idle += idle
        total_present += present
    
    return {
        "week_start": week_start.isoformat(),
        "week_end": week_end.isoformat(),
        "daily_summaries": daily_summaries,
        "total_focus_sec": total_focus,
        "total_idle_sec": total_idle,
        "total_present_sec": total_present,
        "avg_daily_focus_sec": total_focus / 7,
        "avg_daily_present_sec": total_present / 7
    }
