import { useState, type ReactNode } from 'react';
import { View } from 'react-native';
import { words } from '../lib/words';
import { Body, Button, Notice, Row } from './kit';
import { space } from './theme';

/** Runs an action and keeps the message to show, good or bad. */
export function useAct() {
  const [message, setMessage] = useState<{ text: string; bad: boolean } | null>(null);
  const act = async (action: () => Promise<unknown>, done?: string): Promise<boolean> => {
    setMessage(null);
    try { await action(); if (done) setMessage({ text: done, bad: false }); return true; }
    catch (error) { setMessage({ text: words(error), bad: true }); return false; }
  };
  const note: ReactNode = message && <Notice tone={message.bad ? 'alert' : 'plain'}>{message.text}</Notice>;
  return { act, note, say: (text: string) => setMessage({ text, bad: false }) };
}

/** Asks once, in place, before anything that cannot be undone. */
export function Confirm({ label, question, yes, onYes, kind = 'danger' }: { label: string; question: string; yes: string; onYes: () => unknown; kind?: 'danger' | 'plain' }) {
  const [open, setOpen] = useState(false);
  if (!open) return <Button label={label} kind={kind} onPress={() => setOpen(true)} />;
  return (
    <View style={{ gap: space.s }}>
      <Body>{question}</Body>
      <Row><Button label="Keep it" kind="plain" style={{ flex: 1 }} onPress={() => setOpen(false)} /><Button label={yes} kind="danger" style={{ flex: 1 }} onPress={async () => { await onYes(); setOpen(false); }} /></Row>
    </View>
  );
}
