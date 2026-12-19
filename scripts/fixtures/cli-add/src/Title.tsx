import { useDialKit } from 'mallestudio';
import { TITLE } from './config';

export function Title() {
  const title = useDialKit('Title', TITLE, { id: 'title' });
  return <h1>{title.size}</h1>;
}
