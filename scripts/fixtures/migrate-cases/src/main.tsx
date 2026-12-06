import { createRoot } from 'react-dom/client';
import { DialRoot } from 'dialkit';
import 'dialkit/styles.css';
import { Lens } from './Lens';
import { Pen } from './Pen';

createRoot(document.getElementById('root')!).render(
  <>
    <Lens />
    <Pen />
    <DialRoot position="top-right" />
  </>,
);
