import { useState } from 'react';
import fridgeBadge from '../assets/fridge-retro-badge.png';
import { createNewHome, joinHome, parseFamilyInviteInput, setHomeName as saveHomeName, switchFamily } from '../lib/util';
import { importAiKeyFromHash } from '../lib/voiceAi';
import { saveUserHomeBackup, signInWithGoogle } from '../lib/googleAuth';

interface OnboardingModalProps {
  pendingInviteId: string | null;
  onComplete: (familyId: string) => void;
  onDismissPendingInvite?: () => void;
}

export function OnboardingModal({
  pendingInviteId,
  onComplete,
  onDismissPendingInvite,
}: OnboardingModalProps) {
  const [tab, setTab] = useState<'create' | 'join'>(pendingInviteId ? 'join' : 'create');

  // Form fields
  const [homeName, setHomeName] = useState('הבית שלנו');
  const [myName, setMyName] = useState('');
  const [joinCode, setJoinCode] = useState(pendingInviteId || '');
  const [error, setError] = useState('');
  const [googleBusy, setGoogleBusy] = useState(false);
  const [googleHint, setGoogleHint] = useState('');

  const handleGoogleSignIn = async () => {
    if (googleBusy) return;
    setGoogleBusy(true);
    setError('');
    setGoogleHint('');
    const res = await signInWithGoogle(null, homeName);
    setGoogleBusy(false);
    if (!res.ok) {
      if (res.error) setError(res.error);
      return;
    }
    if (res.redirected) return;
    if (res.restoredFamilyId) {
      const display = res.user?.displayName || myName.trim();
      if (res.restoredHomeName) saveHomeName(res.restoredHomeName);
      joinHome(res.restoredFamilyId, display || 'בן משפחה');
      switchFamily(res.restoredFamilyId);
      onComplete(res.restoredFamilyId);
      return;
    }
    if (res.user?.displayName && !myName.trim()) {
      setMyName(res.user.displayName.split(' ')[0]);
    }
    setGoogleHint(`מחובר כ-${res.user?.email || res.user?.displayName || 'Google'} · הקימו בית או הצטרפו לבית קיים`);
  };

  const handleCreate = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError('');
    const fd = new FormData(e.currentTarget);
    const domHome = String(fd.get('homeName') ?? '');
    const domName = String(fd.get('myName') ?? '');
    const trimmedHome = (domHome || homeName).trim() || 'הבית שלנו';
    const trimmedName = (domName || myName).trim();
    if (!trimmedName) {
      setError('נא להזין את שמך או כינוי כדי שבני הבית יראו מי הוסיף כל מוצר');
      return;
    }
    const id = createNewHome(trimmedHome, trimmedName);
    void saveUserHomeBackup(id, trimmedHome);
    onComplete(id);
  };

  const handleJoin = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError('');
    const fd = new FormData(e.currentTarget);
    const domCode = String(fd.get('joinCode') ?? '');
    const domName = String(fd.get('myName') ?? '');
    const raw = (pendingInviteId || domCode || joinCode).trim();
    if (!raw) {
      setError('נא להזין קוד בית או להדביק קישור הזמנה');
      return;
    }
    const trimmedName = (domName || myName).trim();
    if (!trimmedName) {
      setError('נא להזין את שמך או כינוי כדי שבני הבית יראו מי הוסיף כל מוצר');
      return;
    }
    const parsed = parseFamilyInviteInput(raw);
    if (!parsed) {
      setError('קוד הבית לא תקין. דוגמה לקוד תקין: home-abc123');
      return;
    }
    if (parsed.aiHash.startsWith('#ai=')) {
      importAiKeyFromHash(parsed.aiHash);
    }
    joinHome(parsed.familyId, trimmedName);
    void saveUserHomeBackup(parsed.familyId);
    onComplete(parsed.familyId);
  };

  return (
    <div className="onboarding-overlay" role="dialog" aria-modal="true" aria-labelledby="onboarding-title">
      <div className="onboarding-card">
        <div className="onboarding-brand">
          <img src={fridgeBadge} alt="אין כלום בבית" className="onboarding-fridge-badge" />
          <h1 id="onboarding-title" className="onboarding-title">אין כלום בבית</h1>
          <p className="onboarding-tagline">רשימת קניות משפחתית חכמה ומסונכרנת בזמן אמת</p>
        </div>

        {!pendingInviteId && (
          <div className="onboarding-google-wrap">
            <button
              type="button"
              className="google-auth-btn"
              disabled={googleBusy}
              onClick={() => void handleGoogleSignIn()}
            >
              <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
                <path fill="currentColor" d="M21.8 12.2c0-.7-.1-1.4-.2-2H12v3.8h5.5c-.2 1.2-.9 2.3-2 3v2.5h3.2c1.9-1.7 3.1-4.3 3.1-7.3z" />
                <path fill="currentColor" d="M12 22c2.8 0 5.1-.9 6.8-2.5l-3.2-2.5c-.9.6-2.1 1-3.6 1-2.8 0-5.1-1.9-5.9-4.4H2.8v2.6C4.5 19.6 8 22 12 22z" />
                <path fill="currentColor" d="M6.1 13.6c-.2-.6-.3-1.1-.3-1.6s.1-1.1.3-1.6V7.8H2.8C2.1 9.1 1.7 10.5 1.7 12s.4 2.9 1.1 4.2l3.3-2.6z" />
                <path fill="currentColor" d="M12 6c1.5 0 2.9.5 3.9 1.5l2.9-2.9C17.1 3 14.8 2 12 2 8 2 4.5 4.4 2.8 7.8l3.3 2.6C6.9 7.9 9.2 6 12 6z" />
              </svg>
              <span>{googleBusy ? 'מתחבר ל-Google...' : 'המשך עם Google (גיבוי ושחזור בית)'}</span>
            </button>
            {googleHint && <div className="onboarding-google-hint">{googleHint}</div>}
          </div>
        )}

        {pendingInviteId ? (
          <div className="onboarding-invite-banner">
            <div className="invite-pill">הזמנה להצטרפות</div>
            <div className="invite-desc">הוזמנת להצטרף לבית עם הקוד: <strong>{pendingInviteId}</strong></div>
            <form onSubmit={handleJoin} className="onboarding-form" noValidate>
              <label className="onboarding-field">
                <span>השם או הכינוי שלך *</span>
                <input
                  type="text"
                  name="myName"
                  placeholder="למשל: דנה או אמא"
                  value={myName}
                  onChange={(e) => { setMyName(e.target.value); if (error) setError(''); }}
                  required
                  autoFocus
                />
                <span className="field-hint">יופיע בתג שם קטן ליד מוצרים שתוסיף/י לרשימה</span>
              </label>

              {error && <div className="onboarding-error">{error}</div>}

              <button type="submit" className="onboarding-submit-btn">
                הצטרפות לבית 🛒
              </button>

              {onDismissPendingInvite && (
                <button
                  type="button"
                  className="onboarding-subtle-btn"
                  onClick={onDismissPendingInvite}
                >
                  אני רוצה להקים בית חדש משלי
                </button>
              )}
            </form>
          </div>
        ) : (
          <div className="onboarding-body">
            <div className="onboarding-tabs" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'create'}
                className={tab === 'create' ? 'active' : ''}
                onClick={() => { setTab('create'); setError(''); }}
              >
                הקמת בית חדש
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'join'}
                className={tab === 'join' ? 'active' : ''}
                onClick={() => { setTab('join'); setError(''); }}
              >
                הצטרפות לבית קיים
              </button>
            </div>

            {tab === 'create' ? (
              <form onSubmit={handleCreate} className="onboarding-form" noValidate>
                <label className="onboarding-field">
                  <span>שם הבית / המשפחה</span>
                  <input
                    type="text"
                    name="homeName"
                    placeholder="למשל: משפחת ישראלי או הבית שלנו"
                    value={homeName}
                    onChange={(e) => setHomeName(e.target.value)}
                    required
                  />
                </label>

                <label className="onboarding-field">
                  <span>השם או הכינוי שלך *</span>
                  <input
                    type="text"
                    name="myName"
                    placeholder="למשל: יוני או אבא"
                    value={myName}
                    onChange={(e) => { setMyName(e.target.value); if (error) setError(''); }}
                    required
                  />
                  <span className="field-hint">יופיע בתג שם קטן ליד כל מוצר שתוסיף/י לרשימה</span>
                </label>

                {error && <div className="onboarding-error">{error}</div>}

                <button type="submit" className="onboarding-submit-btn">
                  הקמת הבית והתחלת קניות ✨
                </button>
                <div className="onboarding-hint">
                  יוקם עבורכם קוד בית ייחודי, ותוכלו להזמין שותפים ומשפחה בוואטסאפ בכל רגע.
                </div>
              </form>
            ) : (
              <form onSubmit={handleJoin} className="onboarding-form" noValidate>
                <label className="onboarding-field">
                  <span>קוד בית או קישור הזמנה *</span>
                  <input
                    type="text"
                    name="joinCode"
                    dir="auto"
                    placeholder="למשל: home-a1b2c3 או הדבק קישור"
                    value={joinCode}
                    onChange={(e) => { setJoinCode(e.target.value); if (error) setError(''); }}
                    required
                    autoFocus
                  />
                </label>

                <label className="onboarding-field">
                  <span>השם או הכינוי שלך *</span>
                  <input
                    type="text"
                    name="myName"
                    placeholder="למשל: תמר או אמא"
                    value={myName}
                    onChange={(e) => { setMyName(e.target.value); if (error) setError(''); }}
                    required
                  />
                  <span className="field-hint">יופיע בתג שם קטן ליד מוצרים שתוסיף/י</span>
                </label>

                {error && <div className="onboarding-error">{error}</div>}

                <button type="submit" className="onboarding-submit-btn">
                  הצטרפות לבית 🛒
                </button>
                <div className="onboarding-hint">
                  קיבלת קישור בוואטסאפ? הדבק אותו כאן כדי להתחבר מיידית לרשימה המשותפת.
                </div>
              </form>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
