import React from 'react';
import {
  Activity, Bookmark, Bell, Plus, Users, UserRound, TrendingUp, ChevronDown, ChevronRight, PanelLeft, AlertCircle, AlertTriangle, ArrowRight, BadgeCheck, BrainCircuit,
  Building2, Camera, Check, ChevronUp, Circle, CircleCheck, ClipboardCheck,
  Clock, ExternalLink, FileText, GitMerge, Hammer, HandCoins, HardHat, Home,
  ImageOff, Inbox, Landmark, ListFilter, Map, MapPin, MapPinned, MessageCircle,
  Droplets, Layers, Lightbulb, LocateFixed, Maximize2, Minimize2, Route, Trash2,
  Ellipsis, Flag, Heart, LogOut, Moon, MoveHorizontal, Pencil, Play, RefreshCw, Scan, Search, Share2, ShieldAlert, ShieldCheck,
  Siren, Sparkles, Star, Sun, ThumbsUp, UploadCloud, UserCheck, X,
} from 'lucide-react';

const icons = {
  activity: Activity, bookmark: Bookmark, bell: Bell, plus: Plus, users: Users, user: UserRound, trend: TrendingUp, 'chevron-down': ChevronDown, 'alert-circle': AlertCircle, 'alert-triangle': AlertTriangle,
  'arrow-right': ArrowRight, 'badge-check': BadgeCheck, 'brain-circuit': BrainCircuit,
  'building-2': Building2, camera: Camera, check: Check, 'chevron-up': ChevronUp,
  'circle-check': CircleCheck, 'clipboard-check': ClipboardCheck, clock: Clock,
  'external-link': ExternalLink, 'file-text': FileText, 'git-merge': GitMerge,
  hammer: Hammer, 'hand-coins': HandCoins, 'hard-hat': HardHat, home: Home,
  'image-off': ImageOff, inbox: Inbox, landmark: Landmark, 'list-filter': ListFilter,
  map: Map, 'map-pin': MapPin, 'map-pinned': MapPinned, 'message-circle': MessageCircle,
  moon: Moon, 'move-horizontal': MoveHorizontal, play: Play, 'refresh-cw': RefreshCw, scan: Scan,
  search: Search, 'shield-alert': ShieldAlert, 'shield-check': ShieldCheck, siren: Siren,
  sparkles: Sparkles, star: Star, sun: Sun, 'thumbs-up': ThumbsUp,
  droplets: Droplets, layers: Layers, lightbulb: Lightbulb, 'locate-fixed': LocateFixed,
  maximize: Maximize2, minimize: Minimize2, route: Route, 'trash-2': Trash2,
  'upload-cloud': UploadCloud, 'user-check': UserCheck, x: X,
  ellipsis: Ellipsis, flag: Flag, heart: Heart, 'log-out': LogOut, pencil: Pencil, share: Share2,
  'chevron-right': ChevronRight, 'panel-left': PanelLeft,
};

export default function Icon({ name, className = 'w-5 h-5', ...props }) {
  const Component = icons[name] || Circle;
  return <Component className={className} aria-hidden="true" {...props} />;
}
