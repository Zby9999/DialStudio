import { createRoot } from 'react-dom/client';
import { Hero } from './Hero';
import { Card } from './Card';
import { Background } from './Background';
import { Cta } from './Cta';
import { Footer } from './Footer';
import './styles.css';

createRoot(document.getElementById('root')!).render(
  <>
    <Background />
    <Hero />
    <Card />
    <Cta />
    <Footer />
  </>,
);
