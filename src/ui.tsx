import React, { createContext, useContext } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

export const TextScaleContext = createContext(1);

export function ScaledText(props: React.ComponentProps<typeof Text>) {
  const scale = useContext(TextScaleContext);
  const flat = StyleSheet.flatten(props.style) ?? {};
  return <Text {...props} style={[flat, typeof flat.fontSize === 'number' ? { fontSize: flat.fontSize * scale } : null, typeof flat.lineHeight === 'number' ? { lineHeight: flat.lineHeight * scale } : null]} />;
}

export function Card({ children }: { children: React.ReactNode }) {
  return <View style={styles.card}>{children}</View>;
}

export function Field(props: React.ComponentProps<typeof TextInput> & { label: string }) {
  const { label, ...inputProps } = props;
  const scale = useContext(TextScaleContext);
  return <View style={styles.fieldWrap}><ScaledText style={styles.label}>{label}</ScaledText><TextInput {...inputProps} accessibilityLabel={label} style={[styles.input, { fontSize: 16 * scale }, inputProps.multiline && styles.multiline]} placeholderTextColor="#68717d" /></View>;
}

export function Button({ title, onPress, secondary, danger }: { title: string; onPress: () => void; secondary?: boolean; danger?: boolean }) {
  return <Pressable accessibilityRole="button" onPress={onPress} style={[styles.button, secondary && styles.buttonSecondary, danger && styles.buttonDanger]}>
    <ScaledText style={[styles.buttonText, secondary && styles.buttonSecondaryText]}>{title}</ScaledText>
  </Pressable>;
}

export const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#f5f7f5' },
  header: { paddingHorizontal: 20, paddingTop: 12, paddingBottom: 14, backgroundColor: '#f5f7f5' },
  brand: { fontSize: 22, fontWeight: '700', color: '#173c38' },
  headerCaption: { marginTop: 3, fontSize: 13, color: '#52625e' },
  content: { padding: 16, paddingBottom: 26 },
  card: { backgroundColor: '#ffffff', borderRadius: 18, padding: 18, marginBottom: 14, borderWidth: 1, borderColor: '#e3e9e5' },
  kicker: { fontSize: 12, color: '#366a60', fontWeight: '700', letterSpacing: 0.7, marginBottom: 5 },
  heading: { fontSize: 20, lineHeight: 27, fontWeight: '700', color: '#1e302d', marginBottom: 9 },
  stage: { fontSize: 25, lineHeight: 32, fontWeight: '700', color: '#257365', marginBottom: 6 },
  body: { fontSize: 16, lineHeight: 23, color: '#384540', marginBottom: 8 },
  caption: { fontSize: 13, lineHeight: 19, color: '#5b6963', marginBottom: 8 },
  fieldWrap: { marginTop: 8, marginBottom: 8 },
  label: { fontSize: 14, fontWeight: '600', color: '#34433e', marginBottom: 5 },
  input: { minHeight: 46, borderRadius: 10, borderWidth: 1, borderColor: '#b9c8c1', backgroundColor: '#fff', paddingHorizontal: 12, paddingVertical: 10, color: '#17231f', fontSize: 16 },
  multiline: { minHeight: 82, textAlignVertical: 'top' },
  button: { minHeight: 48, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 14, borderRadius: 10, backgroundColor: '#1e6659', marginTop: 8 },
  buttonSecondary: { backgroundColor: '#e7f0ed', borderWidth: 1, borderColor: '#bad1c9' },
  buttonDanger: { backgroundColor: '#9e3434' },
  buttonText: { fontSize: 15, fontWeight: '700', color: '#fff' },
  buttonSecondaryText: { color: '#1d5046' },
  listItem: { fontSize: 15, lineHeight: 22, color: '#34433e', marginTop: 10 },
  nav: { flexDirection: 'row', backgroundColor: '#fff', borderTopWidth: 1, borderColor: '#dce5e0', paddingHorizontal: 4, paddingTop: 7, paddingBottom: 10 },
  navItem: { flex: 1, minHeight: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 10, paddingHorizontal: 2 },
  navSelected: { backgroundColor: '#e4f1ec' },
  navText: { fontSize: 12, color: '#59665f', fontWeight: '500' },
  navTextSelected: { color: '#15584a', fontWeight: '700' },
  error: { marginHorizontal: 16, marginBottom: 8, padding: 12, borderRadius: 12, backgroundColor: '#fff0ee', borderColor: '#e3b6ae', borderWidth: 1 },
  errorText: { fontSize: 14, lineHeight: 20, color: '#742c22' },
  loading: { flex: 1, textAlign: 'center', textAlignVertical: 'center', padding: 24, fontSize: 16, color: '#34433e' },
});
