import assert from 'node:assert/strict';
import {
  assertVoiceIdentityInvariant,
  buildInitialVoiceConfiguration,
  computeAudioCacheKey,
} from '../config/voiceConfig.ts';
import { computeTokenOverlap } from '../services/challengeService.ts';
import { extractCustomAlarmFallback } from '../services/aiDialogueService.ts';

function runVoiceConsistencySuite() {
  const lockedConfig = buildInitialVoiceConfiguration();

  // 1. Permanent config fields exist and are locked
  assert.equal(lockedConfig.isActive, true, 'Voice config must be active');
  assert.equal(lockedConfig.lockedByAdmin, true, 'Voice config must be admin-locked');
  assert.ok(lockedConfig.speakerId.length > 0, 'Permanent speaker ID must be defined');
  assert.ok(lockedConfig.modelId.length > 0, 'Permanent model ID must be defined');
  assert.equal(lockedConfig.configVersion, '1.0.0', 'Config version must be 1.0.0');

  // 2. Valid invariant check across all moods and languages using the SAME locked voice
  const moods = ['caring', 'strict', 'funny', 'motivational'] as const;
  const languages = ['ta-IN', 'en-IN', 'hi-IN'] as const;

  for (const mood of moods) {
    for (const lang of languages) {
      assert.doesNotThrow(
        () =>
          assertVoiceIdentityInvariant(lockedConfig, {
            provider: lockedConfig.provider,
            modelId: lockedConfig.modelId,
            speakerId: lockedConfig.speakerId,
            configVersion: lockedConfig.configVersion,
          }),
        `Invariant failed for mood=${mood}, lang=${lang}`
      );
    }
  }

  // 3. Reject unexpected speaker switch
  assert.throws(
    () =>
      assertVoiceIdentityInvariant(lockedConfig, {
        provider: lockedConfig.provider,
        modelId: lockedConfig.modelId,
        speakerId: 'random-other-speaker',
        configVersion: lockedConfig.configVersion,
      }),
    /Voice consistency invariant violated/
  );

  // 4. Reject unexpected provider switch
  assert.throws(
    () =>
      assertVoiceIdentityInvariant(lockedConfig, {
        provider: lockedConfig.provider === 'sarvam' ? 'gemini-tts' : 'sarvam',
        modelId: lockedConfig.modelId,
        speakerId: lockedConfig.speakerId,
        configVersion: lockedConfig.configVersion,
      }),
    /Voice consistency invariant violated/
  );

  // 5. Reject unexpected version drift
  assert.throws(
    () =>
      assertVoiceIdentityInvariant(lockedConfig, {
        provider: lockedConfig.provider,
        modelId: lockedConfig.modelId,
        speakerId: lockedConfig.speakerId,
        configVersion: '9.9.9',
      }),
    /Voice consistency invariant violated/
  );

  // 6. Deterministic cache key deduplication
  const keyA = computeAudioCacheKey({
    spokenScript: 'Ezhundhiri kanna,  time  is  six thirty!',
    languageCode: 'en-IN',
    configVersion: lockedConfig.configVersion,
    provider: lockedConfig.provider,
    modelId: lockedConfig.modelId,
    speakerId: lockedConfig.speakerId,
  });
  const keyB = computeAudioCacheKey({
    spokenScript: 'Ezhundhiri kanna, time is six thirty!',
    languageCode: 'en-IN',
    configVersion: lockedConfig.configVersion,
    provider: lockedConfig.provider,
    modelId: lockedConfig.modelId,
    speakerId: lockedConfig.speakerId,
  });
  assert.equal(keyA, keyB, 'Normalized script cache keys must match');

  // 7. Challenge speech token overlap check
  assert.ok(
    computeTokenOverlap('I am awake and ready for my goals', 'I am awake and ready') >=
      0.55
  );
  assert.ok(
    computeTokenOverlap('I am awake and ready for my goals', 'five more minutes') < 0.3
  );

  // 8. Guest extraction contains NO personal names or pet names
  const guestDraft = extractCustomAlarmFallback({
    prompt: 'Remind me at 7:15 AM to call mom and take my tablet',
    preferredLanguage: 'english',
    personalityMode: 'caring',
    userName: null,
    isGuest: true,
  });
  assert.equal(guestDraft.language, 'english');
  assert.equal(guestDraft.timeHhmm, '07:15');
  assert.ok(
    guestDraft.spokenAlarmMessage.toLowerCase().includes('call mom') ||
      guestDraft.spokenAlarmMessage.toLowerCase().includes('tablet'),
    'Guest spoken script must include custom task'
  );
  assert.ok(
    !/\b(karthik|priya|arjun|kanna|beta|chella|da|pa)\b/i.test(
      guestDraft.spokenAlarmMessage
    ),
    `Guest spoken script must not contain personal or pet names: ${guestDraft.spokenAlarmMessage}`
  );

  // 9. Signed-in user extraction includes exact user name
  const signedInDraft = extractCustomAlarmFallback({
    prompt: 'Remind me at 9 pm to lock the front gate',
    preferredLanguage: 'english',
    personalityMode: 'strict',
    userName: 'Ananya',
    isGuest: false,
  });
  assert.equal(signedInDraft.timeHhmm, '21:00');
  assert.ok(
    signedInDraft.spokenAlarmMessage.includes('Ananya'),
    `Signed-in script must mention user name Ananya: ${signedInDraft.spokenAlarmMessage}`
  );

  // 10. Tamil Unicode prompt auto-detects tamil and parses காலை time
  const tamilMorning = extractCustomAlarmFallback({
    prompt: 'காலை 6:30 மணிக்கு மருந்து சாப்பிட நினைவூட்டு',
    preferredLanguage: 'english',
    personalityMode: 'caring',
    userName: 'Ananya',
    isGuest: false,
  });
  assert.equal(tamilMorning.language, 'tamil');
  assert.equal(tamilMorning.timeHhmm, '06:30');
  assert.ok(tamilMorning.spokenAlarmMessage.includes('Ananya'));

  // 11. Tamil evening prompt parses மாலை 5:45 -> 17:45 with no name for guest
  const tamilEveningGuest = extractCustomAlarmFallback({
    prompt: 'மாலை 5:45 மணிக்கு நடைப்பயிற்சி போக அலாரம் வை',
    preferredLanguage: 'tamil',
    personalityMode: 'motivational',
    userName: null,
    isGuest: true,
  });
  assert.equal(tamilEveningGuest.language, 'tamil');
  assert.equal(tamilEveningGuest.timeHhmm, '17:45');
  assert.ok(
    !/(karthik|priya|kanna|beta|கண்ணா|செல்லம்)/i.test(
      tamilEveningGuest.spokenAlarmMessage
    ),
    `Tamil guest script must not contain any name: ${tamilEveningGuest.spokenAlarmMessage}`
  );

  console.log('ALL VOICE CONSISTENCY & CUSTOM ALARM TESTS PASSED (11/11 assertions).');
}

runVoiceConsistencySuite();
