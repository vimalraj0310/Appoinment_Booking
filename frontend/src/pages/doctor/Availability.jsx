import ScheduleEditor from '../../components/schedule/ScheduleEditor.jsx';
import { PageHeader } from '../../components/ui/index.jsx';

export default function Availability() {
  return (
    <>
      <PageHeader title="My availability" description="Your working hours, breaks, time off and special working days. Patients can only book inside these times." />
      <ScheduleEditor employeeId="me" />
    </>
  );
}
