import { createFileRoute } from '@tanstack/react-router';
import App from '../App';

export const Route = createFileRoute('/$')({
  ssr: false,
  component: CatchAllPage,
});

function CatchAllPage() {
  return <App />;
}
