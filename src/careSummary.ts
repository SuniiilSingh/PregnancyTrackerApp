export type CareSummaryAppointment = { startsAt: string; type: string | null; notes: string | null };
export type CareSummaryQuestion = { text: string; status: 'open' | 'asked' };
export type CareSummaryJournal = { date: string; entryType: 'symptom' | 'wellbeing'; category: string; severity: number | null; notes: string | null };

export type CareSummaryOptions = {
  includeDueDate: boolean;
  includeAppointments: boolean;
  includeAppointmentNotes: boolean;
  includeOpenQuestions: boolean;
  includeJournal: boolean;
};

export function buildCareSummary(input: {
  preparedAt: string;
  dueDate: string;
  stageEstimate: string;
  appointments: CareSummaryAppointment[];
  questions: CareSummaryQuestion[];
  journal: CareSummaryJournal[];
  options: CareSummaryOptions;
}): string {
  const lines = [
    'Pregnancy Companion — appointment preparation',
    `Prepared: ${input.preparedAt}`,
    '',
    'User-entered details for discussion with your care team. This is not a medical assessment.',
  ];
  if (input.options.includeDueDate) {
    lines.push(`Estimated due date: ${input.dueDate}`, `Date-based stage estimate: ${input.stageEstimate}`);
  }
  if (input.options.includeAppointments) {
    lines.push('', 'Appointments', ...(input.appointments.length
      ? input.appointments.map((appointment) => `- ${appointment.startsAt}${appointment.type ? ` · ${appointment.type}` : ''}${input.options.includeAppointmentNotes && appointment.notes ? `\n  Note: ${appointment.notes}` : ''}`)
      : ['- None saved']));
  }
  if (input.options.includeOpenQuestions) {
    const questions = input.questions.filter((question) => question.status === 'open');
    lines.push('', 'Open questions', ...(questions.length ? questions.map((question) => `- ${question.text}`) : ['- None saved']));
  }
  if (input.options.includeJournal) {
    lines.push('', 'Optional private journal notes', ...(input.journal.length
      ? input.journal.map((entry) => `- ${entry.date} · ${entry.entryType === 'wellbeing' ? 'Wellbeing' : 'Symptom'}: ${entry.category}${entry.severity ? ` · intensity ${entry.severity}/5` : ''}${entry.notes ? ` · ${entry.notes}` : ''}`)
      : ['- None saved']));
  }
  return lines.join('\n');
}
