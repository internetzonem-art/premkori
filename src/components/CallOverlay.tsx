import { useEffect, useRef } from 'react';
import { Mic, MicOff, Phone, PhoneOff, Video, VideoOff } from 'lucide-react';
import type { CallType } from '../types';
import { formatDuration } from '../lib/format';
import { Avatar } from './Avatar';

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
  call: ActiveCallState;
  elapsedSec: number;
  localStream: MediaStream | null;
  remoteStream: MediaStream | null;
  micMuted: boolean;
  cameraOff: boolean;
  onAccept: () => void;
  onReject: () => void;
  onHangup: () => void;
  onToggleMic: () => void;
  onToggleCamera: () => void;
}

export function CallOverlay({
  call,
  elapsedSec,
  localStream,
  remoteStream,
  micMuted,
  cameraOff,
  onAccept,
  onReject,
  onHangup,
  onToggleMic,
  onToggleCamera,
}: CallOverlayProps) {
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);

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

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col items-center justify-between bg-[#0E1F16] text-white"
      role="dialog"
      aria-label={`${call.callType} call with ${call.peerName}`}
    >
      {/* Hidden audio element ensures voice audio plays even when camera isn't rendered */}
      <audio ref={remoteAudioRef} autoPlay playsInline />

      {/* Background video feed when connected video call */}
      {isVideo && remoteStream && (
        <video
          ref={remoteVideoRef}
          autoPlay
          playsInline
          className="absolute inset-0 h-full w-full object-cover"
        />
      )}

      {/* Subtle gradient scrim for legibility */}
      <div className="absolute inset-0 bg-gradient-to-b from-black/60 via-black/25 to-black/75 pointer-events-none" />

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
        {call.mediaNotice && (
          <p className="mt-3 mx-auto max-w-sm rounded-xl bg-black/45 border border-white/15 px-3.5 py-2 text-xs text-amber-200">
            {call.mediaNotice}
          </p>
        )}
      </div>

      {/* Center Avatar (voice call or before remote video arrives) */}
      <div className="relative z-10 flex-1 flex items-center justify-center w-full px-6">
        {(!isVideo || !remoteStream) && (
          <div className="flex flex-col items-center">
            <Avatar name={call.peerName} src={call.peerAvatar} size="xl" />
          </div>
        )}

        {/* Picture-in-Picture Local Camera */}
        {isVideo && localStream && (
          <div className="absolute bottom-6 right-5 sm:right-8 w-28 sm:w-40 aspect-[3/4] sm:aspect-video rounded-2xl overflow-hidden border border-white/25 bg-black/60 shadow-lg">
            <video
              ref={localVideoRef}
              autoPlay
              muted
              playsInline
              className={`h-full w-full object-cover ${cameraOff ? 'opacity-0' : 'opacity-100'}`}
            />
            {cameraOff && (
              <div className="absolute inset-0 flex items-center justify-center bg-[#182920] text-xs text-white/75">
                Camera off
              </div>
            )}
          </div>
        )}
      </div>

      {/* Bottom Call Controls */}
      <div className="relative z-10 w-full px-6 pb-10 pt-4 flex items-center justify-center gap-4 sm:gap-6">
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
              onClick={onToggleMic}
              aria-label={micMuted ? 'Unmute microphone' : 'Mute microphone'}
              className={`h-13 w-13 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                micMuted ? 'bg-white text-[#111816]' : 'bg-white/15 hover:bg-white/25 text-white'
              }`}
            >
              {micMuted ? <MicOff className="h-5 w-5" /> : <Mic className="h-5 w-5" />}
            </button>

            {isVideo && (
              <button
                type="button"
                onClick={onToggleCamera}
                aria-label={cameraOff ? 'Turn on camera' : 'Turn off camera'}
                className={`h-13 w-13 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                  cameraOff ? 'bg-white text-[#111816]' : 'bg-white/15 hover:bg-white/25 text-white'
                }`}
              >
                {cameraOff ? <VideoOff className="h-5 w-5" /> : <Video className="h-5 w-5" />}
              </button>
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
  );
}
