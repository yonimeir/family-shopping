import { useState } from 'react';
import fridgeBadge from '../assets/fridge-retro-badge.png';
import { createNewHome, joinHome, parseFamilyInviteInput } from '../lib/util';
import { importAiKeyFromHash } from '../lib/voiceAi';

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
