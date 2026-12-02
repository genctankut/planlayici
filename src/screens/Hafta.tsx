import { useState } from 'react';
import { DndContext, PointerSensor, TouchSensor, useDraggable, useDroppable, useSensor, useSensors, type DragEndEvent, DragOverlay } from '@dnd-kit/core';
import { eventsOn, useStore } from '../store';
import { WeekEvent } from '../components/EventRow';
import { addDays, DAY_SHORT, mondayOf, MONTHS, parse, today, shortTime } from '../dates';
import { Icon } from '../components/Icon';
import type { Task } from '../types';

function Item({ task, onOpen }: { task: Task; onOpen: (t: Task) => void }) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: task.id });
  return (
    <div ref={setNodeRef} className={'week-item' + (task.done_at ? ' is-done' : '') + (isDragging ? ' is-ghost' : '')}>
      <button type="button" className="week-item-text" onClick={() => onOpen(task)}>
        {task.time_of_day && <span className="mono">{shortTime(task.time_of_day)} </span>}
        {task.title}
        {task.recurrence_id && <Icon name="repeat" size={12} label="Tekrarlayan" />}
      </button>
      <button type="button" className="grip" aria-label="Taşı" {...listeners} {...attributes}>
        <Icon name="grip" size={16} />
      </button>
    </div>
  );
}

function Zone({ id, children, className }: { id: string; children: React.ReactNode; className?: string }) {
  const { setNodeRef, isOver } = useDroppable({ id });
  return <div ref={setNodeRef} className={(className || '') + (isOver ? ' is-over' : '')}>{children}</div>;
}

export function Hafta({ onOpen }: { onOpen: (t: Task) => void }) {
  const { tasks, events, update } = useStore();
  const [start, setStart] = useState(mondayOf(today()));
  const [dragging, setDragging] = useState<Task | null>(null);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 8 } })
  );
  const days = Array.from({ length: 7 }, (_, i) => addDays(start, i));
  const pool = tasks.filter((t) => t.bucket === 'plan' && !t.scheduled_date && !t.done_at);
  const t0 = today();
  const end = addDays(start, 6);
  const s = parse(start), e = parse(end);
  const range = s.getMonth() === e.getMonth()
    ? `${s.getDate()} – ${e.getDate()} ${MONTHS[e.getMonth()]}`
    : `${s.getDate()} ${MONTHS[s.getMonth()]} – ${e.getDate()} ${MONTHS[e.getMonth()]}`;

  const onEnd = (ev: DragEndEvent) => {
    setDragging(null);
    const id = String(ev.active.id);
    const target = ev.over?.id ? String(ev.over.id) : null;
    if (!target) return;
    if (target === 'pool') update(id, { bucket: 'plan', scheduled_date: null });
    else update(id, { bucket: 'plan', scheduled_date: target });
  };

  return (
    <section className="screen screen-wide">
      <header className="screen-head">
        <div className="row-between">
          <div className="eyebrow">{range.toLocaleUpperCase('tr')}</div>
          <div className="row-gap">
            <button type="button" className="icon-btn" aria-label="Önceki hafta" onClick={() => setStart(addDays(start, -7))}><Icon name="left" /></button>
            <button type="button" className="icon-btn" aria-label="Sonraki hafta" onClick={() => setStart(addDays(start, 7))}><Icon name="right" /></button>
          </div>
        </div>
        <h1 className="h1">{start === mondayOf(t0) ? 'Bu hafta' : 'Hafta'}</h1>
        <p className="muted small">Sağdaki tutamaktan tut ve sürükle: başka güne ya da havuza.</p>
      </header>

      <DndContext sensors={sensors} onDragStart={(ev) => setDragging(tasks.find((t) => t.id === ev.active.id) || null)} onDragEnd={onEnd} onDragCancel={() => setDragging(null)}>
        <Zone id="pool" className="card card-sand pool">
          <div className="section-head"><h2 className="h3">Havuz · güne atanmamış</h2><span className="mono muted">{pool.length}</span></div>
          <div className="pool-items">
            {pool.length === 0 && <span className="muted small">Boş. Yakala'da "Bu hafta" seçince buraya düşer.</span>}
            {pool.map((t) => <Item key={t.id} task={t} onOpen={onOpen} />)}
          </div>
        </Zone>

        <div className="week">
          {days.map((d, i) => {
            const items = tasks
              .filter((t) => t.bucket === 'plan' && t.scheduled_date === d)
              .sort((a, b) => (a.time_of_day || '99').localeCompare(b.time_of_day || '99'));
            const dayEvents = eventsOn(events, d);
            return (
              <Zone key={d} id={d} className={'day' + (d === t0 ? ' is-today' : '') + (d < t0 ? ' is-past' : '')}>
                <div className="day-label">
                  <span className="small">{DAY_SHORT[i]}</span>
                  <span className="day-num">{parse(d).getDate()}</span>
                </div>
                <div className="day-items">
                  {dayEvents.map((e) => <WeekEvent key={e.id} event={e} />)}
                  {items.length === 0 && dayEvents.length === 0 && <span className="muted small">Boş gün</span>}
                  {items.map((t) => <Item key={t.id} task={t} onOpen={onOpen} />)}
                </div>
              </Zone>
            );
          })}
        </div>
        <DragOverlay>{dragging ? <div className="week-item is-lifted"><span className="week-item-text">{dragging.title}</span></div> : null}</DragOverlay>
      </DndContext>
    </section>
  );
}
