import { useDialKit } from 'dialstudio';
import { TITLE } from './config';

export function Title() {
  const title = useDialKit('标题', TITLE, { id: 'title' });
  return <h1>{title.size}</h1>;
}
