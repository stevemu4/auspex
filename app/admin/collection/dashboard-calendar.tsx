"use client";
import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import s from "./view.module.css";

const weekdays = ["一", "二", "三", "四", "五", "六", "日"];
function monthStart(month: string, offset: number) {
  const d = new Date(month + "-01T00:00:00Z");
  d.setUTCMonth(d.getUTCMonth() + offset);
  return d.toISOString().slice(0, 7);
}
export function DashboardCalendar({
  today,
  selected,
  onSelect,
}: {
  today: string;
  selected: string;
  onSelect: (day: string) => void;
}) {
  const [browsing, setBrowsing] = useState<{ selected: string; month: string }>({
    selected,
    month: selected.slice(0, 7),
  });
  const month = browsing.selected === selected ? browsing.month : selected.slice(0, 7);
  const setMonth = (nextMonth: string) => setBrowsing({ selected, month: nextMonth });
  const first = new Date(month + "-01T00:00:00Z");
  const end = new Date(monthStart(month, 1) + "-01T00:00:00Z");
  end.setUTCDate(0);
  return (
    <section className={s.monthBox} aria-label="巡检日期">
      <header>
        <h3>
          {first.getUTCFullYear()} 年 {first.getUTCMonth() + 1} 月
        </h3>
        <div>
          <button aria-label="上个月" onClick={() => setMonth(monthStart(month, -1))}>
            <ChevronLeft size={16} />
          </button>
          <button
            aria-label="下个月"
            disabled={month >= today.slice(0, 7)}
            onClick={() => setMonth(monthStart(month, 1))}
          >
            <ChevronRight size={16} />
          </button>
        </div>
      </header>
      <div className={s.calendarGrid}>
        {weekdays.map((d) => (
          <span key={d}>{d}</span>
        ))}
        {Array.from({ length: (first.getUTCDay() + 6) % 7 }, (_, i) => (
          <i key={"space" + i} />
        ))}
        {Array.from({ length: end.getUTCDate() }, (_, i) => {
          const date = month + "-" + String(i + 1).padStart(2, "0");
          return (
            <button
              key={date}
              aria-label={date}
              aria-pressed={selected === date}
              aria-current={date === today ? "date" : undefined}
              disabled={date > today}
              onClick={() => onSelect(date)}
            >
              {i + 1}
            </button>
          );
        })}
      </div>
      {(selected !== today || month !== today.slice(0, 7)) && (
        <button
          className={s.backToday}
          onClick={() => {
            setMonth(today.slice(0, 7));
            onSelect(today);
          }}
        >
          回到今天
        </button>
      )}
    </section>
  );
}
export function BeijingClock() {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    const tick = () => setNow(new Date());
    const init = setTimeout(tick, 0);
    const timer = setInterval(tick, 15000);
    return () => {
      clearTimeout(init);
      clearInterval(timer);
    };
  }, []);
  const hour = now ? (now.getUTCHours() + 8) % 24 : 0,
    min = now?.getUTCMinutes() ?? 0;
  return (
    <div className={s.clockCard}>
      <div className={s.dial} aria-hidden="true">
        {Array.from({ length: 60 }, (_, i) => (
          <i key={i} style={{ transform: "rotate(" + i * 6 + "deg)" }} data-major={i % 5 === 0} />
        ))}
        {now && (
          <>
            <b
              className={s.hourHand}
              style={{ transform: "rotate(" + (hour * 30 + min / 2) + "deg)" }}
            />
            <b className={s.minuteHand} style={{ transform: "rotate(" + min * 6 + "deg)" }} />
          </>
        )}
        <em />
      </div>
      <div>
        <span>北京时间</span>
        <strong>
          {now ? String(hour).padStart(2, "0") + ":" + String(min).padStart(2, "0") : "--:--"}
        </strong>
        <small>
          {now?.toLocaleDateString("zh-CN", {
            timeZone: "Asia/Shanghai",
            month: "long",
            day: "numeric",
            weekday: "long",
          })}
        </small>
      </div>
    </div>
  );
}
