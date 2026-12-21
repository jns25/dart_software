import { useId, useState } from 'react';
import type { ReactNode } from 'react';
import styles from './Group.module.css';

interface GroupProps {
  /** Stable key; the open/closed state is remembered per group in this browser. */
  id: string;
  title: string;
  /** One line under the title that says what is inside, shown while closed. */
  summary?: string;
  defaultOpen?: boolean;
  children: ReactNode;
}

function readOpen(id: string, fallback: boolean): boolean {
  try {
    const stored = localStorage.getItem(`wp-group-${id}`);
    return stored === null ? fallback : stored === '1';
  } catch {
    return fallback;
  }
}

/** A settings block that folds open and shut. Its content only mounts once it has been opened. */
export function Group({ id, title, summary, defaultOpen = false, children }: GroupProps) {
  const [open, setOpen] = useState(() => readOpen(id, defaultOpen));
  const [seen, setSeen] = useState(open);
  const bodyId = useId();

  function toggle() {
    const next = !open;
    setOpen(next);
    if (next) setSeen(true);
    try {
      localStorage.setItem(`wp-group-${id}`, next ? '1' : '0');
    } catch {
      /* private mode: the state just is not remembered */
    }
  }

  return (
    <section className={styles.group} data-open={open} data-testid={`group-${id}`}>
      <h2 className={styles.heading}>
        <button
          type="button"
          className={styles.head}
          aria-expanded={open}
          aria-controls={bodyId}
          onClick={toggle}
        >
          <span className={styles.text}>
            <span className={styles.title}>{title}</span>
            {summary && <span className={styles.summary}>{summary}</span>}
          </span>
          <svg
            className={styles.chevron}
            viewBox="0 0 12 8"
            width="14"
            height="10"
            aria-hidden="true"
          >
            <path
              d="M1 1.5l5 5 5-5"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </button>
      </h2>
      <div id={bodyId} className={styles.collapse}>
        <div className={styles.clip} inert={!open}>
          <div className={styles.body}>{seen && children}</div>
        </div>
      </div>
    </section>
  );
}
