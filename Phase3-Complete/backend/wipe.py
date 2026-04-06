import sqlite3
import os
print("Wiping database in:", os.getcwd())
try:
    conn = sqlite3.connect('activity_tracker.db')
    c = conn.cursor()
    c.execute("DELETE FROM presence_intervals")
    c.execute("DELETE FROM idle_intervals")
    c.execute("DELETE FROM app_usage")
    c.execute("DELETE FROM browser_usage")
    c.execute("DELETE FROM daily_summaries")
    conn.commit()
    c.execute("SELECT COUNT(*) FROM daily_summaries")
    print("Remaining summaries:", c.fetchone()[0])
    conn.close()
    print("DONE wiping SQLite")
except Exception as e:
    print("Error:", e)
