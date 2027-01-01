// t159: what the line type buttons on Technical Review do: ask, send the change, show the changed order or the server's refusal.
import { switchQuestion } from './switchQuestion.js';

export const switchLine = async (order, line, type, orders, { ask, send, show, tell }) => {
  const question = switchQuestion(order, line, type, orders);
  if (question && !ask(question)) return;
  let changed;
  try {
    changed = await send(order.id, line.id, type);
  } catch (error) {
    const message = error?.message;
    tell(message == null || message === '' ? 'The type of this line could not be changed.' : message);
    return;
  }
  show(changed);
};
