import { useEffect, useRef, useState } from 'react';
import {
  Mic,
  MicOff,
  Phone,
  PhoneOff,
  SwitchCamera,
  Video,
  VideoOff,
  Volume1,
  Volume2,
  Wifi,
} from 'lucide-react';
import type { CallType } from '../types';
import { formatDuration } from '../lib/format';
import { startRingtoneLoop, type RingtoneHandle } from '../lib/ringtones';
import { Avatar } from './Avatar';

export type NetworkQuality = 'hd' | 'standard' | 'saver';

export interface ActiveCallState {
  callId: string;
  peerId: string;
  peerName: string;
  peerAvatar: string;
  callType: CallType;
  phase: 'outgoing' | 'incoming' | 'connected' | 'ended';
  startedAtMs?: number;
  endReason?: string;
  mediaNotice?: string;
}

interface CallOverlayProps {
  token: string;
  ringtoneId: string;
  call: ActiveCallState;
  elapsedSec: number;
  localStream: MediaStream | null;
  remoteStream: MediaStream | null;
  micMuted: boolean;
  cameraOff: boolean;
  facingMode: 'user' | 'environment';
  speakerMode: 'loud' | 'normal';
  networkQuality: NetworkQuality;
  onAccept: () => void;
  onReject: () => void;
  onHangup: () => void;
  onToggleMic: () => void;
  onToggleCamera: () => void;
  onFlipCamera: () => void;
  onToggleSpeaker: () => void;
}

export function CallOverlay({
  token,
  ringtoneId,
  call,
  elapsedSec,
  localStream,
  remoteStream,
  micMuted,
  cameraOff,
  facingMode,
  speakerMode,
  networkQuality,
  onAccept,
  onReject,
  onHangup,
  onToggleMic,
  onToggleCamera,
  onFlipCamera,
  onToggleSpeaker,
}: CallOverlayProps) {
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const ringHandleRef = useRef<RingtoneHandle | null>(null);
  const [ringBlocked, setRingBlocked] = useState(false);

  useEffect(() => {
    if (localVideoRef.current && localStream) {
      localVideoRef.current.srcObject = localStream;
    }
  }, [localStream, call.phase]);

  useEffect(() => {
    if (remoteVideoRef.current && remoteStream) {
      remoteVideoRef.current.srcObject = remoteStream;
    }
    if (remoteAudioRef.current && remoteStream) {
      remoteAudioRef.current.srcObject = remoteStream;
    }
  }, [remoteStream, call.phase]);

  // Apply Loud Speaker vs Normal Speaker / Earpiece routing
  useEffect(() => {
    const audioEl = remoteAudioRef.current as (HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> }) | null;
    const videoEl = remoteVideoRef.current as (HTMLVideoElement & { setSinkId?: (id: string) => Promise<void> }) | null;

    if (audioEl) {
      audioEl.volume = speakerMode === 'loud' ? 1.0 : 0.45;
    }
    if (videoEl) {
      videoEl.volume = speakerMode === 'loud' ? 1.0 : 0.45;
    }

    if (navigator.mediaDevices?.enumerateDevices && audioEl?.setSinkId) {
      navigator.mediaDevices
        .enumerateDevices()
        .then((devices) => {
          const outputs = devices.filter((d) => d.kind === 'audiooutput');
          if (outputs.length < 2) return;
          const target =
            speakerMode === 'loud'
              ? outputs.find((d) => /speaker/i.test(d.label)) || outputs[0]
              : outputs.find((d) => /earpiece|headset|receiver|handset/i.test(d.label)) || outputs[0];
          if (target?.deviceId) {
            audioEl.setSinkId?.(target.deviceId).catch(() => {});
            videoEl?.setSinkId?.(target.deviceId).catch(() => {});
          }
        })
        .catch(() => {});
    }
  }, [speakerMode, remoteStream]);

  // Incoming Call Ringtone (chosen preset/custom + Web Audio fallback) + Phone Vibration
  useEffect(() => {
    if (call.phase !== 'incoming') {
      ringHandleRef.current?.stop();
      ringHandleRef.current = null;
      setRingBlocked(false);
      if (typeof navigator !== 'undefined' && navigator.vibrate) {
        navigator.vibrate(0);
      }
      return;
    }

    setRingBlocked(false);
    ringHandleRef.current = startRingtoneLoop(ringtoneId, token, () => {
      setRingBlocked(true);
    });

    const triggerVibrate = () => {
      if (typeof navigator !== 'undefined' && navigator.vibrate) {
        navigator.vibrate([600, 250, 600, 250, 600]);
      }
    };
    triggerVibrate();
    const vibTimer = setInterval(triggerVibrate, 2600);

    return () => {
      clearInterval(vibTimer);
      ringHandleRef.current?.stop();
      ringHandleRef.current = null;
      if (typeof navigator !== 'undefined' && navigator.vibrate) {
        navigator.vibrate(0);
      }
    };
  }, [call.phase, ringtoneId, token]);

  const handleManualUnmuteRing = () => {
    ringHandleRef.current?.stop();
    setRingBlocked(false);
    ringHandleRef.current = startRingtoneLoop(ringtoneId, token);
  };

  const isVideo = call.callType === 'video';
  const statusText =
    call.phase === 'incoming'
      ? isVideo
        ? 'Incoming video call...'
        : 'Incoming voice call...'
      : call.phase === 'outgoing'
        ? 'Calling...'
        : call.phase === 'connected'
          ? formatDuration(elapsedSec)
          : call.endReason === 'missed'
            ? 'No answer'
            : call.endReason === 'rejected'
              ? 'Call declined'
              : 'Call ended';

  const qualityLabel =
    networkQuality === 'hd'
      ? 'HD · Good network'
      : networkQuality === 'standard'
        ? 'Standard · Auto'
        : 'Data Saver · Slow network';

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col items-center justify-between bg-[#0E1F16] text-white"
      role="dialog"
      aria-label={`${call.callType} call with ${call.peerName}`}
    >
      <audio ref={remoteAudioRef} autoPlay playsInline />

      {isVideo && remoteStream && (
        <video
          ref={remoteVideoRef}
          autoPlay
          playsInline
          className="absolute inset-0 h-full w-full object-cover"
        />
      )}

      <div className="absolute inset-0 bg-gradient-to-b from-black/65 via-black/25 to-black/80 pointer-events-none" />

      {/* Top Info */}
      <div className="relative z-10 w-full px-6 pt-8 pb-4 text-center">
        <p className="text-xs font-medium tracking-wide text-white/75 mb-1">
          PREMKORI {isVideo ? 'Video Call' : 'Voice Call'}
        </p>
        <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight">
          {call.peerName}
        </h2>
        <p className="text-sm text-white/85 mt-1 font-mono tabular-nums">
          {statusText}
        </p>

        {isVideo && call.phase === 'connected' && (
          <div className="mt-2 inline-flex items-center gap-1.5 text-[11px] text-white/80">
            <Wifi
              className={`h-3.5 w-3.5 ${
                networkQuality === 'hd'
                  ? 'text-[#4ADE80]'
                  : networkQuality === 'standard'
                    ? 'text-[#FBBF24]'
                    : 'text-[#F87171]'
              }`}
            />
            <span>{qualityLabel}</span>
          </div>
        )}

        {call.phase === 'incoming' && ringBlocked && (
          <button
            type="button"
            onClick={handleManualUnmuteRing}
            className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-white/15 hover:bg-white/25 border border-white/25 px-3.5 py-1.5 text-xs font-medium text-white cursor-pointer"
          >
            <Volume2 className="h-3.5 w-3.5" />
            <span>Tap to enable ringtone</span>
          </button>
        )}

        {call.mediaNotice && (
          <p className="mt-3 mx-auto max-w-sm rounded-xl bg-black/45 border border-white/15 px-3.5 py-2 text-xs text-amber-200">
            {call.mediaNotice}
          </p>
        )}
      </div>

      {/* Center Avatar & PiP Local Video */}
      <div className="relative z-10 flex-1 flex items-center justify-center w-full px-6">
        {(!isVideo || !remoteStream) && (
          <div className="flex flex-col items-center">
            <Avatar name={call.peerName} src={call.peerAvatar} size="xl" />
          </div>
        )}

        {isVideo && localStream && (
          <div className="absolute bottom-6 right-5 sm:right-8 w-28 sm:w-40 aspect-[3/4] sm:aspect-video rounded-2xl overflow-hidden border border-white/25 bg-black/60 shadow-lg">
            <video
              ref={localVideoRef}
              autoPlay
              muted
              playsInline
              className={`h-full w-full object-cover ${facingMode === 'user' ? '-scale-x-100' : ''} ${cameraOff ? 'opacity-0' : 'opacity-100'}`}
            />
            {cameraOff && (
              <div className="absolute inset-0 flex items-center justify-center bg-[#182920] text-xs text-white/75">
                Camera off
              </div>
            )}
          </div>
        )}
      </div>

      {/* Bottom Call Controls: Speaker, Mic, Camera, Flip Camera, Hangup */}
      <div className="relative z-10 w-full px-4 pb-10 pt-4 flex flex-col items-center gap-3">
        {call.phase !== 'incoming' && (
          <span className="text-[11px] text-white/70">
            {speakerMode === 'loud' ? 'Loud Speaker' : 'Normal Speaker'}
            {isVideo ? ` · ${facingMode === 'user' ? 'Front camera' : 'Back camera'}` : ''}
          </span>
        )}
        <div className="flex items-center justify-center gap-3 sm:gap-4 flex-wrap">
          {call.phase === 'incoming' ? (
            <>
              <button
                type="button"
                onClick={onReject}
                aria-label="Decline call"
                className="h-14 w-14 rounded-full bg-[#DC2626] hover:bg-[#B91C1C] flex items-center justify-center transition-colors cursor-pointer shadow-lg"
              >
                <PhoneOff className="h-6 w-6 text-white" />
              </button>
              <button
                type="button"
                onClick={onAccept}
                aria-label="Accept call"
                className="h-14 w-14 rounded-full bg-[#16A34A] hover:bg-[#15803D] flex items-center justify-center transition-colors cursor-pointer shadow-lg"
              >
                {isVideo ? <Video className="h-6 w-6 text-white" /> : <Phone className="h-6 w-6 text-white" />}
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={onToggleSpeaker}
                title={speakerMode === 'loud' ? 'Switch to normal speaker' : 'Switch to loud speaker'}
                aria-label={speakerMode === 'loud' ? 'Switch to normal speaker' : 'Switch to loud speaker'}
                className={`h-12 w-12 sm:h-13 sm:w-13 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                  speakerMode === 'loud' ? 'bg-white text-[#111816]' : 'bg-white/15 hover:bg-white/25 text-white'
                }`}
              >
                {speakerMode === 'loud' ? <Volume2 className="h-5 w-5" /> : <Volume1 className="h-5 w-5" />}
              </button>

              <button
                type="button"
                onClick={onToggleMic}
                aria-label={micMuted ? 'Unmute microphone' : 'Mute microphone'}
                className={`h-12 w-12 sm:h-13 sm:w-13 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                  micMuted ? 'bg-white text-[#111816]' : 'bg-white/15 hover:bg-white/25 text-white'
                }`}
              >
                {micMuted ? <MicOff className="h-5 w-5" /> : <Mic className="h-5 w-5" />}
              </button>

              {isVideo && (
                <>
                  <button
                    type="button"
                    onClick={onToggleCamera}
                    aria-label={cameraOff ? 'Turn on camera' : 'Turn off camera'}
                    className={`h-12 w-12 sm:h-13 sm:w-13 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                      cameraOff ? 'bg-white text-[#111816]' : 'bg-white/15 hover:bg-white/25 text-white'
                    }`}
                  >
                    {cameraOff ? <VideoOff className="h-5 w-5" /> : <Video className="h-5 w-5" />}
                  </button>

                  <button
                    type="button"
                    onClick={onFlipCamera}
                    title={facingMode === 'user' ? 'Switch to back camera' : 'Switch to front camera'}
                    aria-label="Flip camera"
                    className="h-12 w-12 sm:h-13 sm:w-13 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center transition-colors cursor-pointer"
                  >
                    <SwitchCamera className="h-5 w-5" />
                  </button>
                </>
              )}

              <button
                type="button"
                onClick={onHangup}
                aria-label="End call"
                className="h-14 w-14 rounded-full bg-[#DC2626] hover:bg-[#B91C1C] flex items-center justify-center transition-colors cursor-pointer shadow-lg"
              >
                <PhoneOff className="h-6 w-6 text-white" />
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
