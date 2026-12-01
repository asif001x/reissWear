import { useEffect, useState } from 'react';

/** The id of the settings card nearest the top of the screen (below the sticky header). */
export default function useActiveSection(ids, ready = true) {
  const [active, setActive] = useState(ids[0]);
  const key = ids.join(' ');
  useEffect(() => {
    if (!ready || typeof IntersectionObserver !== 'function') return undefined;
    const visible = new Map();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) visible.set(entry.target.id, entry.isIntersecting);
        const first = key.split(' ').find((id) => visible.get(id));
        if (first) setActive(first);
      },
      // The band just below the sticky header counts as "in view".
      { rootMargin: '-80px 0px -55% 0px' },
    );
    for (const id of key.split(' ')) {
      const element = document.getElementById(id);
      if (element) observer.observe(element);
    }
    return () => observer.disconnect();
  }, [key, ready]);
  return [active, setActive];
}
