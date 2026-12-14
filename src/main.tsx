import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';

const isEditableTarget = (target: EventTarget | null): boolean => {
  if (!(target instanceof HTMLElement)) return false;
  return Boolean(target.closest('input, textarea, [contenteditable="true"]'));
};

window.addEventListener('selectstart', (e) => {
  if (!isEditableTarget(e.target)) {
    e.preventDefault();
  }
});

window.addEventListener('contextmenu', (e) => {
  if (!isEditableTarget(e.target)) {
    e.preventDefault();
  }
});

window.addEventListener('gesturestart', (e) => {
  e.preventDefault();
}, { passive: false });

createRoot(document.getElementById('root')!).render(<App />);
