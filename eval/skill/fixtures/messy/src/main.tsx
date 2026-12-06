import { createRoot } from 'react-dom/client';
import { Card } from './Card';
import { Banner } from './Banner';
import './styles.css';

createRoot(document.getElementById('root')!).render(
  <>
    <Banner />
    <Card />
  </>,
);
