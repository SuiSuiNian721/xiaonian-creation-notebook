import React, { useEffect, useRef } from 'react';
import { mountStudio } from './studio.js';
import styles from './style.css';

export const inject = ['slots', 'layout', 'fileActions'];

export function apply(ctx) {
  const draft = {
    name: '', instruction: '', model: 'slim', eyeTemplate: 'eye_A',
    references: [], source: null, parentId: null, selectedJobId: null,
    pendingRequest: null, settings: null,
  };
  const mounted = new Set();
  function StudioPanel() {
    const element = useRef(null);
    useEffect(() => {
      const dispose = mountStudio(element.current, { draft, fileActions: ctx.fileActions });
      mounted.add(dispose);
      return () => { mounted.delete(dispose); dispose(); };
    }, []);
    return React.createElement('div', { ref: element, className: 'afs-skin' });
  }
  function PanelIcon({ size = 18 }) {
    return React.createElement('svg', {
      width: size, height: size, viewBox: '0 0 24 24', fill: 'none',
      stroke: 'currentColor', strokeWidth: 1.6, strokeLinejoin: 'round', 'aria-hidden': true,
    }, React.createElement('path', { d: 'M12 2 21 7v10l-9 5-9-5V7l9-5Zm0 10 9-5M12 12 3 7m9 5v10M7.5 4.5l9 5' }));
  }
  ctx.effect(() => {
    const style = document.createElement('style');
    style.dataset.aiFutureSkin = '';
    style.textContent = styles;
    document.head.append(style);
    return () => { for (const dispose of mounted) dispose(); mounted.clear(); style.remove(); };
  }, 'ai-future-skin: panel resources');
  ctx.slots.inject('main', () => ctx.slots.register({ name: 'main', key: 'ai-future-mc-skin' }, StudioPanel));
  ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
    name: 'sidebar.panellist', id: 'ai-future-mc-skin', label: 'MC 皮肤', order: 80,
  }, PanelIcon));
}
