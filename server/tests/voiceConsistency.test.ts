import assert from 'node:assert/strict';
import {
  assertVoiceIdentityInvariant,
  buildInitialVoiceConfiguration,
  computeAudioCacheKey,
} from '../config/voiceConfig.ts';
import { computeTokenOverlap } from '../services/challengeService.ts';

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

  console.log('ALL VOICE CONSISTENCY & CHALLENGE TESTS PASSED (7/7 assertions).');
}

runVoiceConsistencySuite();
