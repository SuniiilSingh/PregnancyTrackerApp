import React, { useEffect, useState } from 'react';
import { Alert, Share, View } from 'react-native';
import { addPlan, Appointment, PlanItem, PlanKind, planKinds, removePlan, updatePlan } from './storage';
import { Button, Card, Field, ScaledText as T, styles as s } from './ui';

const suggestions: Record<PlanKind, string[]> = {
  'Visit checklist': ['Check travel time', 'Write down questions', 'Bring appointment documents'],
  'Hospital bag': ['Phone charger', 'Comfortable clothes', 'Toiletries'],
  'Birth preferences': ['Who I want with me', 'How I prefer to communicate', 'What helps me feel comfortable'],
  'Care contacts': ['My care team', 'Local maternity unit', 'Someone who can help with transport'],
  'Milestones': ['A moment to remember', 'A note to my future self'],
  'Support tasks': ['Arrange a ride', 'Help with meals', 'Pick up supplies'],
  'Timer': ['Rest', 'Activity'],
};

function Clock({ item }: { item: PlanItem }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (item.finishedAt) return;
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(tick);
  }, [item.finishedAt]);
  const seconds = Math.floor(((item.finishedAt ? Date.parse(item.finishedAt) : now) - Date.parse(item.createdAt)) / 1000);
  return <T style={s.stage}>{seconds < 0 ? 'Check device clock' :
    [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60].map(n => String(n).padStart(2, '0')).join(':')}</T>;
}

export function Planner({ owner, plans, appointments, reload, back }: {
  owner: string; plans: PlanItem[]; appointments: Appointment[]; reload: () => Promise<void>; back: () => void;
}) {
  const [kind, setKind] = useState<PlanKind>('Visit checklist');
  const [draft, setDraft] = useState('');
  const [editing, setEditing] = useState<PlanItem | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const items = plans.filter(i => i.pregnancyId === owner);
  const running = items.find(i => i.kind === 'Timer' && !i.finishedAt);
  const rows = items.filter(i => i.kind === kind);
  const checklist = ['Hospital bag', 'Visit checklist', 'Support tasks'].includes(kind);
  const shareable = [
    ...appointments.filter(a => a.pregnancyId === owner).map(a => ({ id: 'a/' + a.id, text: `Appointment · ${a.startsAt} ${a.type ?? ''}` })),
    ...items.filter(i => i.kind !== 'Timer' && i.kind !== 'Care contacts').map(i => ({ id: 'p/' + i.id, text: `${i.kind} · ${i.text}` })),
  ];
  const message = shareable.filter(i => selected.includes(i.id)).map(i => i.text).join('\n');
  const reset = () => { setEditing(null); setDraft(''); };
  async function change(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    try {
      await action();
      setSelected([]);
      reset();
      await reload();
    } catch {
      Alert.alert('Could not update your plan', 'Check the saved items before trying again.');
    } finally { setBusy(false); }
  }
  function finish(item: PlanItem) {
    if (Date.parse(item.createdAt) > Date.now()) return Alert.alert('Check the time on your device');
    void change(() => updatePlan({ ...item, finishedAt: item.finishedAt ? null : new Date().toISOString() }));
  }
  async function share() {
    if (!message) return;
    try { await Share.share({ message }); }
    catch { Alert.alert('Could not open sharing'); }
    finally { setSelected([]); }
  }
  return <>
    <Card>
      <T style={s.heading}>My plan</T>
      <T style={s.caption}>Choose what matters to you. Each list belongs to this record.</T>
      {running && <><T style={s.body}>Running · {running.text}</T><Clock item={running} />
        <Button title="Stop and save" onPress={() => finish(running)} /></>}
      {planKinds.map(k => <Button key={k} title={k + ' · ' + items.filter(i => i.kind === k).length} secondary={kind !== k}
        onPress={() => { setKind(k); reset(); }} />)}
    </Card>
    <Card>
      <T style={s.heading}>{kind}</T>
      {checklist && <T style={s.caption}>{rows.filter(i => i.finishedAt).length} of {rows.length} done</T>}
      {kind === 'Timer' && <T style={s.caption}>Elapsed time uses your device clock and continues while the app is closed. Clock changes can affect the result. This tool does not assess health.</T>}
      {kind === 'Care contacts' && <T style={s.caption}>Enter a name and number you have verified. These stay out of shared plans.</T>}
      {(!running || kind !== 'Timer' || editing) && <>
        <Field label={editing ? 'Edit item' : 'New item'} multiline value={draft} onChangeText={setDraft} placeholder="Type here or choose a starting point" />
        {!draft && suggestions[kind].map(text => <Button key={text} secondary title={text} onPress={() => setDraft(text)} />)}
        <Button title={editing ? 'Save changes' : kind === 'Timer' ? 'Start timer' : 'Add item'} onPress={() => {
          if (!draft.trim()) return Alert.alert('Enter a short description');
          void change(() => editing ? updatePlan({ ...editing, text: draft.trim() }) : addPlan(owner, kind, draft));
        }} />
        {editing && <Button secondary title="Cancel edit" onPress={reset} />}
      </>}
      {rows.map(i => <View key={i.id}>
        <T style={s.listItem}>{i.text}</T>
        <T style={s.caption}>{new Date(i.createdAt).toLocaleString()}</T>
        {i.kind === 'Timer' && i.finishedAt && <Clock item={i} />}
        {checklist && <Button secondary title={i.finishedAt ? 'Done · Reopen' : 'Mark done'} onPress={() => finish(i)} />}
        <Button secondary title="Edit" onPress={() => { setDraft(i.text); setEditing(i); }} />
        <Button secondary title="Remove" onPress={() => Alert.alert('Remove this item?', i.text, [
          { text: 'Cancel' }, { text: 'Remove', style: 'destructive', onPress: () => void change(() => removePlan(i)) },
        ])} />
      </View>)}
    </Card>
    <Card>
      <T style={s.heading}>Share with someone helping you</T>
      <T style={s.caption}>Pick individual items. No journal, appointment notes or contact list is added. Recipients can keep a copy.</T>
      {!shareable.length && <T style={s.body}>Add a plan item or appointment to choose it here.</T>}
      {shareable.map(i => <Button key={i.id} secondary={!selected.includes(i.id)}
        title={(selected.includes(i.id) ? 'Remove from share · ' : 'Select · ') + i.text}
        onPress={() => setSelected(prev => prev.includes(i.id) ? prev.filter(id => id !== i.id) : [...prev, i.id])} />)}
      {!!message && <><T style={s.listItem}>Preview</T><T style={s.body}>{message}</T>
        <Button title="Share selected items" onPress={() => void share()} />
        <Button secondary title="Clear selection" onPress={() => setSelected([])} /></>}
    </Card>
    <Button title="Back to home" secondary onPress={back} />
  </>;
}
