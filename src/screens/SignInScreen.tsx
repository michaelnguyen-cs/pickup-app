import { useEffect, useRef, useState } from 'react';
import { api } from '../lib/api';
import { supabase } from '../lib/supabase';
import { words } from '../lib/words';
import type { Props } from '../navigation';
import { useArea } from '../state/area';
import { isReadyToPlay, useSession } from '../state/session';
import { Body, Button, Field, Heading, Link, Notice, Page, Small, Toggle } from '../ui/kit';

/** Email, code, then a first name and the 18+ check. People who finished before go straight back. */
export function SignInScreen({ route }: Props<'SignIn'>) {
  const { signedIn, profile, refresh, finish } = useSession();
  const { sports } = useArea();
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [adult, setAdult] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const done = useRef(false);

  useEffect(() => { if (profile?.first_name) setName((n) => n || profile.first_name!); }, [profile]);
  useEffect(() => {
    if (signedIn && isReadyToPlay(profile) && !done.current) { done.current = true; finish(); }
  }, [signedIn, profile, finish]);

  const send = async () => {
    setProblem(null);
    const { error } = await supabase.auth.signInWithOtp({ email: email.trim(), options: { shouldCreateUser: true } });
    if (!error) setSent(true);
    else setProblem(error.status === 429 ? 'Too many tries. Wait a minute, then ask for a new code.' : /invalid|format/i.test(error.message) ? 'Check the email address.' : words(error));
  };
  const check = async () => {
    setProblem(null);
    const { error } = await supabase.auth.verifyOtp({ email: email.trim(), token: code.trim(), type: 'email' });
    if (error) setProblem('That code didn’t work. Check it, or ask for a new one.');
  };
  const save = async () => {
    setProblem(null);
    try {
      await api.saveProfile({ firstName: name, sports: sports.length ? sports : undefined });
      if (!profile?.is_adult) await api.confirmAdult();
      await refresh();
    } catch (error) { setProblem(words(error)); }
  };
  const note = problem && <Notice tone="alert">{problem}</Notice>;

  if (signedIn) {
    return (
      <Page>
        <Heading>One last thing</Heading>
        <Field label="First name" hint="Only people in the same game see it." value={name} onChangeText={setName} maxLength={40} autoComplete="given-name" textContentType="givenName" />
        <Toggle label="I’m 18 or over" detail="Pick-Up is for adults only for now." on={adult || !!profile?.is_adult} onPress={setAdult} />
        {note}
        <Button label="Continue" disabled={!name.trim() || !(adult || profile?.is_adult)} onPress={save} />
      </Page>
    );
  }
  return (
    <Page>
      <Heading>{`Sign in${route.params?.reason ? ` ${route.params.reason}` : ''}`}</Heading>
      {!sent ? <>
        <Field label="Email" value={email} onChangeText={setEmail} autoCapitalize="none" autoCorrect={false} keyboardType="email-address" autoComplete="email" textContentType="emailAddress" onSubmitEditing={send} returnKeyType="go" />
        {note}
        <Button label="Email me a code" disabled={!/^\S+@\S+\.\S+$/.test(email.trim())} onPress={send} />
        <Small tone="soft">New here? This makes your account too. There’s no password.</Small>
      </> : <>
        <Body>We sent a code to {email.trim()}. It can take a minute, and it may be in spam.</Body>
        <Field label="Code" value={code} onChangeText={setCode} keyboardType="number-pad" autoComplete="one-time-code" textContentType="oneTimeCode" maxLength={10} onSubmitEditing={check} />
        {note}
        <Button label="Sign in" disabled={code.trim().length < 6} onPress={check} />
        <Link label="Send a new code" onPress={send} />
        <Link label="Use a different email" onPress={() => { setSent(false); setCode(''); setProblem(null); }} />
      </>}
    </Page>
  );
}
