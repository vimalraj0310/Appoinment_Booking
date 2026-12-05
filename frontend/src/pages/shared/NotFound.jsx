import { Compass } from 'lucide-react';
import { Button, EmptyState } from '../../components/ui/index.jsx';

export default function NotFound() {
  return (
    <div className="mx-auto max-w-xl px-4 py-16">
      <EmptyState
        icon={Compass}
        title="Page not found"
        description="The page you are looking for does not exist or has been moved."
        action={<Button to="/">Back to the home page</Button>}
      />
    </div>
  );
}
