import React, { useState } from 'react';
import { Alert, Linking, View } from 'react-native';
import { Library, PublishedWeekContent } from './contentApi';
import { ReadingPreferences } from './storage';
import { Button, Card, Field, ScaledText as T, styles as s } from './ui';

type Props = {
  library: Library; reading: ReadingPreferences; save: (prefs: ReadingPreferences) => void;
  correction: (reference: string) => void;
};
const keyOf = (item: PublishedWeekContent) => item.locale + '/' + item.week;
function toggle(keys: string[], key: string) {
  return keys.includes(key) ? keys.filter(i => i !== key) : [...keys, key];
}

function Source({ title, publisher, url }: PublishedWeekContent['sources'][number]) {
  return <Button title={`${title} · ${publisher} ↗`} secondary onPress={() =>
    Alert.alert('Open external website?', url, [{ text: 'Cancel' }, { text: 'Open', onPress: () =>
      void Linking.openURL(url).catch(() => Alert.alert('Link unavailable')) }])} />;
}

export function Article({ item, library, reading, save, correction }: Props & { item: PublishedWeekContent }) {
  const [more, setMore] = useState(false);
  const key = keyOf(item);
  const hidden = reading.hidden.includes(key);
  const earlier = library.history.filter(h => h.week === item.week);
  return <>
    <T style={s.kicker}>WEEK {item.week} · {item.locale}</T>
    <T style={s.heading}>{item.title}</T>
    {!hidden && <>
      <T style={s.body}>{item.development}</T>
      {(!reading.brief || more) && <>
        <T style={s.body}>{item.maternalChanges}</T>
        <T style={s.body}>{item.practicalInfo}</T>
      </>}
      {reading.brief && <Button secondary title={more ? 'Show less' : 'Read more'} onPress={() => setMore(!more)} />}
      <T style={s.caption}>Reviewed by {item.reviewerRole} · {item.reviewedAt} · v{item.contentVersion}</T>
      {!!earlier.length && <T style={s.caption}>Past reviews · {earlier.map(h => `v${h.version} (${h.reviewedAt})`).join(', ')}</T>}
      {item.sources.map((link, i) => <Source key={i} {...link} />)}
      <Button title={reading.saved.includes(key) ? 'Remove bookmark' : 'Bookmark'} secondary
        onPress={() => save({ ...reading, saved: toggle(reading.saved, key) })} />
      <Button title="Report a correction" secondary onPress={() => correction(item.locale + ' week ' + item.week + ' v' + item.contentVersion)} />
    </>}
    <Button title={hidden ? 'Unhide article' : 'Hide article'} secondary
      onPress={() => save({ ...reading, hidden: toggle(reading.hidden, key) })} />
  </>;
}

export function LibraryView(props: Props) {
  const [query, search] = useState('');
  const [filter, choose] = useState('All');
  const { library, reading, save } = props;
  const needle = query.trim().toLowerCase();
  const visible = library.weeks.filter(item => {
    const key = keyOf(item);
    if ((filter === 'Hidden') !== reading.hidden.includes(key)) return false;
    if (filter === 'Saved' && !reading.saved.includes(key)) return false;
    if (/^\d+$/.test(needle)) return item.week === Number(needle);
    return [item.title, item.development, item.maternalChanges, item.practicalInfo]
      .some(field => field.toLowerCase().includes(needle));
  });
  return <>
    <Card>
      <T style={s.heading}>Reading library · {library.locale}</T>
      <Field label="Find a topic or week" value={query} onChangeText={search} placeholder="Search on this device" />
      {['All', 'Saved', 'Hidden'].map(name => <Button key={name} title={name} secondary={filter !== name} onPress={() => choose(name)} />)}
      <Button title={reading.brief ? 'Show full articles' : 'Use short view'} secondary onPress={() => save({ ...reading, brief: !reading.brief })} />
      {!visible.length && <T style={s.listItem}>No matching articles.</T>}
    </Card>
    <Card>
      <T style={s.heading}>Local care resources</T>
      {!library.resources.length && <T style={s.body}>No reviewed links for this region yet. You can save your own contacts in My plan.</T>}
      {library.resources.map((r, i) => <View key={i}><Source {...r} />
        <T style={s.caption}>Reviewed by {r.reviewerRole} · {r.reviewedAt} · valid until {r.expiresAt}</T></View>)}
    </Card>
    {visible.map(item => <Card key={keyOf(item)}><Article {...props} item={item} /></Card>)}
  </>;
}
