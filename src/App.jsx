import React, { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { api, upload } from './lib/api.js';
import Icon from './components/Icon.jsx';
import ReviewDialog from './components/ReviewDialog.jsx';
import CitizenHome from './components/CitizenHome.jsx';
import ReportTracking, { TrackingSearch } from './components/ReportTracking.jsx';
import CivicShell, { CivicSignIn } from './components/CivicShell.jsx';
import { CivicButton, CivicState, civicStyle } from './components/CivicUI.jsx';
import { scopedPath, useCityPreference, useCivicResource } from './lib/useCivicHome.js';
import AuthoritySpatial from './components/AuthoritySpatial.jsx';
import OperationsShell from './components/OperationsShell.jsx';
import ContractorWorkspace from './components/ContractorWorkspace.jsx';
import { AuthoritySummary, CaseWorkspace, OperationsFilters, OperationsQueue, activeReport, needsProof, needsReview, overdueReport, verifiedReport } from './components/AuthorityWorkspace.jsx';
import { ContractorDirectory, EscrowWorkspace, Management, WhatsAppOverview } from './components/OperationsManagement.jsx';
import { postLink } from './lib/civicParticipation.js';

const ReportFlow = lazy(() => import('./components/ReportFlow.jsx'));
const PublicMap = lazy(() => import('./components/PublicMap.jsx'));
const Community = lazy(() => import('./components/Community.jsx'));
const Activity = lazy(() => import('./components/Activity.jsx'));
const MapPreview = lazy(() => import('./components/PublicMap.jsx').then(module => ({ default: module.MapPreview })));
const authorityPages = [
  {id:'overview', name:'Overview', icon:'activity', primary:true},
  {id:'queue', name:'Work queue', mobileName:'Queue', icon:'list-filter', primary:true},
  {id:'map', name:'Spatial map', mobileName:'Map', icon:'map', primary:true},
  {id:'review', name:'Human review', mobileName:'Review', icon:'user-check', primary:true},
  {id:'proofs', name:'Proof verification', icon:'clipboard-check'},
  {id:'contractors', name:'Contractors', icon:'hard-hat'},
  {id:'updates', name:'Community updates', icon:'message-circle'},
  {id:'management', name:'Management tools', icon:'layers'},
];
const demoEnabled = import.meta.env.VITE_URBANFIX_DEMO === 'true'
  || (import.meta.env.DEV && import.meta.env.VITE_URBANFIX_DEMO !== 'false');
const accountRole = user => user?.account_role || ({ youth: 'citizen', admin: 'administrator' }[user?.role] || user?.role);
const permits = (user, permission) => user?.permissions?.includes(permission);
function accountWorkspace(user) {
  const role = user?.account_role;
  if (role === 'contractor' && permits(user, 'assignments:own')) return 'contractor';
  if ((role === 'authority' && permits(user, 'operations:scoped')) || (role === 'administrator' && permits(user, 'operations:all'))) return 'admin';
  return '';
}
const sharedReportId = () => new URLSearchParams(window.location.search).get('report')?.trim();
const sharedPostId = () => new URLSearchParams(window.location.search).get('post')?.trim() || '';
const mapFallback = <div className="uf-map-placeholder" role="status">Loading map…</div>;

    const absoluteMediaUrl = (url) => {
      if (!url || url.startsWith('http') || url.startsWith('data:') || url.startsWith('blob:')) return url;
      return `${window.location.origin}${url}`;
    };

    const DEMO_IMAGE_BY_CATEGORY = {
      'Road Infrastructure': 'https://images.unsplash.com/photo-1515162816999-a0c47dc192f7?auto=format&fit=crop&q=80&w=800',
      'Drainage / Sewerage': 'https://images.unsplash.com/photo-1530587191325-3db32d826c18?auto=format&fit=crop&q=80&w=800',
      'Waste Management': 'https://images.unsplash.com/photo-1542601906990-b4d3fb778b09?auto=format&fit=crop&q=80&w=800',
    };

    const normalizeReport = (item) => ({
      ...item,
      id: item.complaint_id || item.id,
      title: item.summary || item.title || item.description,
      cityId: item.location?.city_id,
      neighborhood: item.location?.neighborhood,
      location: typeof item.location === 'string' ? item.location : item.location?.area || 'Location pending',
      coordinates: item.coordinates || { lat: item.location?.latitude, lng: item.location?.longitude },
      confidence: typeof item.confidence === 'number'
        ? `${item.needs_review ? 'Needs Human Review' : 'AI Confidence'} (${Math.round(item.confidence * 100)}%)`
        : item.confidence,
      duplicates: item.duplicate_count ?? item.duplicates ?? 0,
      beforeImage: absoluteMediaUrl(
        item.image_url
        || item.resolution_evidence?.before_image_url
        || item.beforeImage
        || (item.data_label === 'Demo' ? DEMO_IMAGE_BY_CATEGORY[item.category] : null)
      ),
      afterImage: absoluteMediaUrl(item.resolution_evidence?.after_image_url || item.afterImage),
      timeline: (item.status_history || item.timeline || []).map(entry => ({
        step: entry.status || entry.step,
        at: entry.at,
        time: entry.at ? new Date(entry.at).toLocaleString() : entry.time,
        note: entry.note,
        done: entry.done !== false,
      })),
    });

    // Used only by the explicit judge demo action when the API is unavailable.
    const DEMO_REPORT = {
        id: 'CP-88390',
        category: 'Waste Management',
        title: 'Overflowing Municipal Garbage Bin',
        location: 'Main Commercial Market, Block B',
        coordinates: { lat: 30.262, lng: 71.520 },
        severity: 'High',
        status: 'Resolved',
        data_label: 'Demo',
        priority_score: 71,
        priority_breakdown: { severity: 30, duplicates_and_affected: 9, age: 10, location_impact: 17, critical_safety: 5 },
        resolution_approvals: { contractor: true, government: true },
        fully_verified: true,
        department: 'Sanitation Authority',
        reportedAt: '2026-08-19T14:20:00Z',
        confidence: 'High Confidence (96.1%)',
        duplicates: 1,
        beforeImage: 'https://images.unsplash.com/photo-1530587191325-3db32d826c18?auto=format&fit=crop&q=80&w=800',
        afterImage: 'https://images.unsplash.com/photo-1542601906990-b4d3fb778b09?auto=format&fit=crop&q=80&w=800',
        description: 'Commercial waste spill overflowing onto pedestrian walkway.',
        timeline: [
          { step: 'Reported', time: '02:20 PM', done: true },
          { step: 'AI Assessed', time: '02:21 PM', done: true },
          { step: 'Assigned', time: '02:45 PM', done: true },
          { step: 'In Progress', time: '03:10 PM', done: true },
          { step: 'Resolved', time: '05:00 PM', done: true }
        ]
    };

    // --- MAIN APP COMPONENT ---
    export default function App() {
      const [activeTab, setActiveTab] = useState(() => sharedPostId() ? 'local-community' : sharedReportId() ? 'track' : 'landing');
      const [activePost, setActivePost] = useState(sharedPostId);
      const [darkMode, setDarkMode] = useState(() => localStorage.getItem('urbanfix-theme') === 'dark');
      const [reports, setReports] = useState([]);
      const [reportDataState, setReportDataState] = useState('loading');
      const [reportsTruncated, setReportsTruncated] = useState(false);
      const [selectedReport, setSelectedReport] = useState(null);
      

      // Multi-step Citizen Form
      const [scopedReports, setScopedReports] = useState([]);
      const [sessionLoading, setSessionLoading] = useState(true);
      const [signIn, setSignIn] = useState(false);
      const [reportVisited, setReportVisited] = useState(false);
      const [linkedReportCount, setLinkedReportCount] = useState(0);
      const exploreSignIn = useRef(false);
      const communitySignIn = useRef(false);
      const afterSignIn = useRef(null);
      const [mapSearch, setMapSearch] = useState(null);
      const location = useCityPreference();
      const cityId = location.cityId;
      const publicSection = ['landing', 'map'].includes(activeTab);
      const cityIssues = useCivicResource(cityId && publicSection ? scopedPath('/complaints', cityId) : '');
      const impact = useCivicResource(activeTab === 'landing' ? scopedPath('/activity/city-impact', cityId) : '');
      const resolutionResponse = useCivicResource(activeTab === 'landing' ? scopedPath('/activity/resolutions', cityId, { limit: '1' }) : '');
      const communityFeed = useCivicResource(activeTab === 'landing' ? scopedPath('/community/posts', cityId, { limit: '4' }) : '');
      const [trackingError, setTrackingError] = useState('');
      const [trackingBusy, setTrackingBusy] = useState(false);
      const trackingRequest = useRef(null);
      const [trackingQuery, setTrackingQuery] = useState(() => sharedReportId() || '');
      const [submittedReportId, setSubmittedReportId] = useState('');
      const [repairRequests, setRepairRequests] = useState([]);
      const [repairForm, setRepairForm] = useState({ complaint_id: '', estimated_price: '', plan: '', estimated_hours: 24 });
      const [adminView, setAdminView] = useState('overview');
      const [caseId, setCaseId] = useState('');
      const [operationState, setOperationState] = useState('loading');
      const [operationTruncated, setOperationTruncated] = useState(false);
      const [operationOverview, setOperationOverview] = useState(null);
      const [operationRevision, setOperationRevision] = useState(0);
      const [contractorJobs, setContractorJobs] = useState([]);
      const [contractorProfile, setContractorProfile] = useState(null);
      const [contractors, setContractors] = useState([]);
      const [contractorState, setContractorState] = useState('loading');
      const [contractorHasMore, setContractorHasMore] = useState(false);
      const [reviewReport, setReviewReport] = useState(null);
      const [reviewBusy, setReviewBusy] = useState(false);
      const [reviewError, setReviewError] = useState('');
      const [authUser, setAuthUser] = useState(null);
      const dashboard = useCivicResource(activeTab==='admin' && adminView==='overview'
        && permits(authUser,'operations:all') ? '/dashboard' : '', authUser?.user_id);
      const operationalOffers = useCivicResource(activeTab==='admin' && accountWorkspace(authUser)==='admin'
        && ['proofs','contractors'].includes(adminView) ? '/offers' : '', operationRevision);
      const [authMode, setAuthMode] = useState('login');
      const [authForm, setAuthForm] = useState({name:'',email:'',password:'',confirmPassword:'',phone:'',payoutAccount:''});
      const [authBusy, setAuthBusy] = useState(false);
      const [authError, setAuthError] = useState('');

      // Admin Filters
      const [searchQuery, setSearchQuery] = useState('');
      const [queueFilters, setQueueFilters] = useState({days:'all',state:'unresolved',category:'all',severity:'all',sort:'priority'});
      const [toast, setToast] = useState(null);
      const toastTimer = useRef(null);
      const publicMapMemory = useRef({});
      const authorityCamera = useRef(null);
      const authUserRef = useRef(null);
      const authVersionRef = useRef(0);

      useEffect(() => { authUserRef.current = authUser; }, [authUser]);
      useEffect(() => {
        if (!authUser || !afterSignIn.current) return;
        const resume = afterSignIn.current;
        afterSignIn.current = null;
        resume();
      }, [authUser]);


      useEffect(() => {
        document.documentElement.classList.toggle('dark', darkMode);
        localStorage.setItem('urbanfix-theme', darkMode ? 'dark' : 'light');
        document.querySelector('meta[name="theme-color"]')?.setAttribute('content', darkMode ? '#101a16' : '#FAFBF9');
      }, [darkMode]);

      useEffect(() => {
        loadSession();
        if (!sharedPostId() && sharedReportId()) trackById(sharedReportId());
        const restorePost = () => {
          const id = sharedPostId();
          setActivePost(id);
          if (id) setActiveTab('local-community');
        };
        window.addEventListener('popstate', restorePost);
        return () => window.removeEventListener('popstate', restorePost);
      }, []);

      useEffect(() => {
        if (!authUser || ![accountWorkspace(authUser), 'community'].includes(activeTab)) return;
        const timer = setInterval(() => {
          if (!document.hidden) void refreshData(authUser);
        }, 30000);
        return () => clearInterval(timer);
      }, [activeTab, authUser]);

      const loadSession = async () => {
        const requestVersion = authVersionRef.current;
        try {
          const user = await api('/auth/me');
          if (requestVersion !== authVersionRef.current) return;
          window.URBANFIX_CSRF = user.csrf_token;
          setAuthUser(user);
          const destination = accountWorkspace(user);
          if (destination && !sharedReportId()) setActiveTab(current => current === 'landing' ? destination : current);
          setSessionLoading(false);
          await refreshData(user);
        } catch (error) {
          if (requestVersion !== authVersionRef.current) return;
          setSessionLoading(false);
          if (error.status === 401) {
            window.URBANFIX_CSRF = '';
            setAuthUser(null);
            await refreshData(null);
          } else {
            await refreshData(authUserRef.current);
            if (authUserRef.current) showToast('Connection interrupted. Your account remains signed in and will retry automatically.');
          }
        }
      };

      const refreshData = async (knownUser = authUser) => {
        const authVersion = authVersionRef.current;
        const currentSession = () => authVersion === authVersionRef.current;
        try {
          const complaintData = await api('/complaints');
          if (!currentSession()) return;
          const liveReports = complaintData.complaints.map(normalizeReport);
          setReportsTruncated(Boolean(complaintData.pagination?.has_more));
          setReports(liveReports);
          setReportDataState('ready');
          setSelectedReport(current => current ? (liveReports.find(report => report.id === current.id) || current) : null);
        } catch {
          if (!currentSession()) return;
          setReportDataState('error');
          if (authUserRef.current) showToast('Live reports are temporarily unavailable.');
        }
        if (permits(knownUser,'operations:all')) {
          try {
            const result = await api('/contractors');
            if (!currentSession()) return;
            setContractors(result.contractors || []);
          } catch {
            if (!currentSession()) return;
            setContractors([]);
          }
        } else { setContractors([]); }
        if (accountWorkspace(knownUser) === 'admin') {
          try {
            const queue = await api('/operations/queue?include_overview=true');
            if (!currentSession()) return;
            setScopedReports((queue.items || []).map(normalizeReport));
            setOperationTruncated(Boolean(queue.has_more));
            setOperationOverview(queue.overview);
            setOperationState('ready');
          } catch {
            if (!currentSession()) return;
            setScopedReports([]); setOperationState('error');
          }
        } else { setScopedReports([]); setOperationState('loading'); }
        if (accountWorkspace(knownUser) === 'contractor') {
          try {
            const work = await api('/offers');
            if (!currentSession()) return;
            setContractorJobs(work.offers || []); setContractorProfile(work.contractor || null);
            setContractorHasMore(Boolean(work.has_more)); setContractorState('ready');
          } catch {
            if (!currentSession()) return;
            setContractorState('error');
          }
        } else { setContractorJobs([]); setContractorProfile(null); setContractorState('loading'); }
        if (knownUser) {
          try {
            const result = await api('/repair-requests');
            if (currentSession()) setRepairRequests(result.requests || []);
          } catch (error) {
            if (currentSession()) { setRepairRequests([]); showToast(`Repair records unavailable: ${error.message}`); }
          }
        } else {
          setRepairRequests([]);
        }
      };

      const authenticate = async (forcedMode = null) => {
        const selectedMode = ['login', 'register'].includes(forcedMode) ? forcedMode : authMode;
        setAuthError('');
        if (selectedMode === 'register' && authForm.password !== authForm.confirmPassword) return setAuthError('Passwords do not match.');
        authVersionRef.current += 1;
        setAuthBusy(true);
        try {
          const path = selectedMode === 'register' ? '/auth/register' : '/auth/login';
          const payload = selectedMode === 'register' ? {name:authForm.name.trim(),email:authForm.email.trim(),password:authForm.password,phone:authForm.phone.trim(),payout_account_id:authForm.payoutAccount.trim()} : {email:authForm.email.trim(),password:authForm.password};
          const user = await api(path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
          window.URBANFIX_CSRF = user.csrf_token; setAuthUser(user); setAuthForm({name:'',email:'',password:'',confirmPassword:'',phone:'',payoutAccount:''});
          setSignIn(false);
          setSessionLoading(false);
          const destination = accountWorkspace(user);
          if (destination && !exploreSignIn.current && !communitySignIn.current) setActiveTab(destination);
          exploreSignIn.current = false;
          communitySignIn.current = false;
          await refreshData(user);
          if (user.name) showToast(`Welcome, ${user.name}.`);
        } catch (error) { setAuthError(error.message); showToast(error.message); }
        finally { setAuthBusy(false); setSessionLoading(false); }
      };

      const updateContractorJob = async (offer, status, proof, onProgress) => {
        if (status === 'Proof Submitted') {
          if (!proof.image || !proof.report_url.trim() || !proof.note.trim() || !proof.public_access_confirmed) {
            throw new Error('Add a photo, public Drive report, completion notes and access confirmation.');
          }
          const data = new FormData();
          data.append('image', proof.image);
          data.append('report_url', proof.report_url.trim());
          data.append('note', proof.note.trim());
          data.append('public_access_confirmed', String(proof.public_access_confirmed));
          const result = await upload(`/offers/${offer.offer_id}/proof`, data, {onProgress});
          setContractorJobs(jobs=>jobs.map(job=>job.offer_id===offer.offer_id ? {...job,status:result.status,
            after_image_url:result.resolution_evidence?.after_image_url,note:proof.note} : job));
        } else {
          const updated = await api(`/offers/${offer.offer_id}/status`,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({status})});
          setContractorJobs(jobs=>jobs.map(job=>job.offer_id===offer.offer_id ? {...job,...updated} : job));
        }
        void refreshData(authUser);
      };

      const refreshOperations = () => {
        setOperationRevision(value=>value+1);
        void refreshData(authUser);
      };

      const confirmHumanReview = async form => {
        if (!reviewReport) return;
        setReviewBusy(true);
        setReviewError('');
        try {
          const updated = await api(`/complaints/${reviewReport.id}/override`, {method:'PATCH', headers:{'Content-Type':'application/json'}, body:JSON.stringify({final_category:form.category,final_severity:form.severity,final_department:form.department.trim(),reason:form.reason.trim()})});
          setSelectedReport(normalizeReport(updated)); setReviewReport(null); refreshOperations(); showToast(`${reviewReport.id} reviewed and ready for assignment.`);
        } catch (error) { setReviewError(error.message); }
        finally { setReviewBusy(false); }
      };

      const approveContractor = async (contractor, approved) => {
        try { await api(`/contractors/${contractor.contractor_id}/approval`,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({approved})}); await refreshData(authUser); showToast(`Contractor ${approved?'approved':'rejected'}.`); }
        catch(error) { showToast(error.message); }
      };

      const rateContractor = async (report, score) => {
        const authority = accountWorkspace(authUser) === 'admin';
        const token = sessionStorage.getItem(`urbanfix-reporter-${report.id}`);
        if (!authority && !token) return showToast('Only the original reporter or authority can rate this work.');
        try { const updated=await api(`/complaints/${report.id}/${authority?'authority':'reporter'}-contractor-rating`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({score,token})}); setSelectedReport(normalizeReport(updated)); await refreshData(authUser); showToast(`${score}-star rating recorded.`); }
        catch(error) { showToast(error.message); }
      };

      const logout = async () => {
        authVersionRef.current += 1;
        try { await api('/auth/logout',{method:'POST'}); } catch (error) { if (error.status !== 401) return showToast('Could not sign out. Try again.'); }
        window.URBANFIX_CSRF='';
        setAuthUser(null); setRepairRequests([]); setContractors([]); setScopedReports([]); setOperationState('loading');
        setContractorJobs([]); setContractorProfile(null); setContractorState('loading');
        setReviewReport(null); setCaseId(''); setAdminView('overview'); setActiveTab('landing');
        showToast('Logged out securely.');
      };

      const showToast = (msg) => {
        clearTimeout(toastTimer.current);
        setToast(msg);
        toastTimer.current = setTimeout(() => setToast(null), 3500);
      };
      useEffect(() => () => clearTimeout(toastTimer.current), []);

      const reportSubmitted = created => {
        const report = normalizeReport(created);
        if (created.reporter_verification_token) {
          try { sessionStorage.setItem(`urbanfix-reporter-${report.id}`, created.reporter_verification_token); } catch { /* Tracking remains public. */ }
        }
        void refreshData();
        setSelectedReport(report);
        setTrackingQuery(report.id);
        setSubmittedReportId(report.id);
        setLinkedReportCount(report.duplicates);
        setActiveTab('track');
      };

      const trackById = async (value = trackingQuery) => {
        if (!value.trim()) return setTrackingError('Enter a report ID.');
        const input = value.trim().toUpperCase();
        const complaintId = input.startsWith('CP-') ? input : `CP-${input}`;
        if (!/^CP-[A-Z0-9]+(?:-[A-Z0-9]+)*$/.test(complaintId)) {
          setTrackingError('Enter a valid public report ID.');
          return;
        }
        if (sharedPostId()) {
          window.history.replaceState({}, '', `/?report=${encodeURIComponent(complaintId)}`);
          setActivePost('');
        }
        trackingRequest.current?.abort();
        const controller = new AbortController();
        trackingRequest.current = controller;
        setActiveTab('track');
        setTrackingQuery(complaintId);
        setSelectedReport(current => current?.id === complaintId ? current : null);
        setSubmittedReportId('');
        setTrackingBusy(true);
        setTrackingError('');
        try {
          const result = await api(`/track/${encodeURIComponent(complaintId)}`, { signal: controller.signal });
          if (controller.signal.aborted) return;
          setSelectedReport(normalizeReport(result.complaint || result));
          window.scrollTo(0, 0);
        } catch (error) {
          if (!controller.signal.aborted) setTrackingError(error.status === 404 ? 'Report not found. Check the ID and try again.' : error.message);
        } finally { if (!controller.signal.aborted) setTrackingBusy(false); }
      };

      const openJudgeDemo = () => {
        const demo = reports.find(report => report.status === 'Resolved' || report.fully_verified) || reports[0] || DEMO_REPORT;
        setSubmittedReportId('');
        setTrackingQuery(demo.id);
        setTrackingError('');
        setSelectedReport(demo);
        setActiveTab('track');
      };

      const openTracking = report => {
        trackingRequest.current?.abort();
        setTrackingBusy(false);
        setSubmittedReportId('');
        setSelectedReport(report);
        setTrackingQuery(report.id);
        setTrackingError('');
        setActiveTab('track');
        window.scrollTo(0, 0);
      };

      const shareTracking = async report => {
        const link = new URL('/', window.location.origin);
        link.searchParams.set('report', report.id);
        if (navigator.canShare?.({ url: link.href })) {
          try {
            await navigator.share({ title: `UrbanFix report ${report.id}`, url: link.href });
            return;
          } catch (error) {
            if (error.name === 'AbortError') return;
          }
        }
        try {
          await navigator.clipboard.writeText(link.href);
          showToast('Tracking link copied.');
        } catch {
          showToast('Sharing is unavailable. Use the public report ID instead.');
        }
      };

      const approveResolution = async (report, stakeholder) => {
        try {
          const updated = await api(`/complaints/${report.id}/resolution-approval`, { method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify({stakeholder, approved:true}) });
          setSelectedReport(normalizeReport(updated)); await refreshData(); showToast(`${stakeholder} approval recorded.`);
        } catch (error) { showToast(error.message); }
      };

      const nextOperationalStatus = report => ({
        'Submitted': 'Assigned', 'Needs Review': 'Assigned', 'Assigned': 'Acknowledged',
        'Contractor Offer Sent': 'Acknowledged', 'Acknowledged': 'In Progress', 'Reopened - Needs Review': 'Assigned'
      })[report.status] || null;

      const markAffected = async report => {
        const result = await api(`/complaints/${encodeURIComponent(report.id)}/affected-too`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}',
        });
        const updated = normalizeReport(result.complaint);
        setSelectedReport(current => current?.id === updated.id ? updated : current);
        setReports(current => current.map(item => item.id === updated.id ? updated : item));
        return result.message || 'Confirmation recorded.';
      };

      const submitRepairRequest = async () => {
        if (accountRole(authUser) !== 'citizen') return showToast('Log in with a youth account first.');
        try {
          const created = await api('/repair-requests', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({...repairForm, estimated_price: Number(repairForm.estimated_price), estimated_hours: Number(repairForm.estimated_hours)})
          });
          setRepairForm({ complaint_id: '', estimated_price: '', plan: '', estimated_hours: 24 });
          await refreshData();
          showToast(`Repair request ${created.request_id} sent to the authority.`);
        } catch (error) { showToast(error.message); }
      };

      const decideRepair = async (request, approved, budget) => {
        await api(`/repair-requests/${request.request_id}/decision`, {
          method:'PATCH', headers:{'Content-Type':'application/json'},
          body:JSON.stringify({approved, approved_budget:approved ? budget : null, note:approved ? 'Reviewed budget reserved pending proof.' : 'Request declined by authority.'})
        });
        refreshOperations();
      };

      const submitProofFile = async (request, file) => {
        if (!file) return;
        const data = new FormData();
        data.append('image', file);
        data.append('completion_note', `Completion evidence submitted for ${request.request_id}.`);
        try {
          await api(`/repair-requests/${request.request_id}/proof-with-image`, {method:'POST', body:data});
          await refreshData(); showToast('Completion photo uploaded for government verification.');
        } catch (error) { showToast(error.message); }
      };

      const releaseFunds = async request => {
        await api(`/repair-requests/${request.request_id}/release-funds`, { method: 'POST' });
        refreshOperations();
      };

      const role = accountRole(authUser);
      const workspace = accountWorkspace(authUser);
      const operationalReports = React.useMemo(() => scopedReports.filter(item=>item.data_label!=='Demo'), [scopedReports]);
      const reportCategories = [...new Set(operationalReports.map(item => item.category).filter(Boolean))].sort();
      const filterAdminReports = useCallback(items => items.filter(item => {
        const searchable = `${item.id} ${item.title || ''} ${item.category} ${item.location} ${item.status}`.toLowerCase();
        if (searchQuery && !searchable.includes(searchQuery.toLowerCase())) return false;
        if (queueFilters.category !== 'all' && item.category !== queueFilters.category) return false;
        if (queueFilters.severity !== 'all' && item.severity !== queueFilters.severity) return false;
        if (queueFilters.state === 'assigned' && !['Assigned','In Progress','Evidence Uploaded'].includes(item.status)) return false;
        if (queueFilters.state === 'unresolved' && !activeReport(item)) return false;
        if (queueFilters.state === 'resolved' && item.status !== 'Resolved') return false;
        if (queueFilters.state === 'overdue' && !overdueReport(item)) return false;
        if (queueFilters.state === 'verified' && !verifiedReport(item)) return false;
        if (queueFilters.state === 'needs_action' && !['Submitted','Needs Review'].includes(item.status)) return false;
        if (queueFilters.days !== 'all') {
          const reported = new Date(item.created_at || item.reportedAt || 0);
          if (!reported.getTime() || reported < new Date(Date.now() - Number(queueFilters.days) * 86400000)) return false;
        }
        return true;
      }).sort((a,b) => {
        if (queueFilters.sort === 'oldest') return new Date(a.created_at || a.reportedAt || 0) - new Date(b.created_at || b.reportedAt || 0);
        if (queueFilters.sort === 'newest') return new Date(b.created_at || b.reportedAt || 0) - new Date(a.created_at || a.reportedAt || 0);
        return Number(b.priority_score || 0) - Number(a.priority_score || 0);
      }), [searchQuery, queueFilters]);
      const filteredAdminReports = React.useMemo(() => filterAdminReports(operationalReports), [filterAdminReports, operationalReports]);

      const resetQueueFilters = () => {
        setSearchQuery('');
        setQueueFilters({days:'all',state:'unresolved',category:'all',severity:'all',sort:'priority'});
      };

      const proofOrders = new Set((operationalOffers.data?.offers || []).filter(order=>order.status==='Proof Submitted').map(order=>order.complaint_id));
      const pendingProof = report => needsProof(report) || proofOrders.has(report.id);
      const displayedAdminReports = adminView === 'review'
        ? filteredAdminReports.filter(needsReview)
        : adminView === 'proofs'
          ? filteredAdminReports.filter(pendingProof)
          : filteredAdminReports;

      const publicReports = React.useMemo(() => reports.filter(report => demoEnabled || report.data_label !== 'Demo'), [reports]);
      const publicMap = activeTab === 'map';
      useEffect(() => {
        window.scrollTo(0, 0);
      }, [activeTab]);
      const authority = activeTab === 'admin' && workspace === 'admin';
      const professional = Boolean(workspace && activeTab===workspace);
      const authorityTitle = ({overview:'City operations',queue:'Municipal work queue',map:'Spatial map',review:'Human review',
        proofs:'Proof verification',contractors:'Contractors',updates:'Community updates',management:'Management',
        whatsapp:'WhatsApp intake',funding:'Youth Escrow'})[adminView];
      const chooseAuthority = destination => {
        setCaseId('');
        if (destination!==adminView && ['review','proofs'].includes(destination)) {
          resetQueueFilters();
          setQueueFilters(filters=>({...filters,state:'all'}));
        }
        setAdminView(destination);
      };
      const openMetric = destination => {
        resetQueueFilters();
        if (['review','proofs'].includes(destination)) chooseAuthority(destination);
        else { setQueueFilters(filters=>({...filters,state:destination})); chooseAuthority('queue'); }
      };
      const publicCityReports = React.useMemo(() => cityId
        ? (cityIssues.data?.complaints || []).map(normalizeReport).filter(report => report.data_label !== 'Demo')
        : publicReports, [cityId, cityIssues.data, publicReports]);
      const previewReports = React.useMemo(() => publicCityReports.filter(report => report.data_label !== 'Demo'), [publicCityReports]);
      const homeIssues = { ...cityIssues, state: cityId ? cityIssues.state : reportDataState,
        retry: cityId ? cityIssues.retry : () => refreshData(),
        data: publicCityReports.filter(report => report.data_label !== 'Demo' && report.status !== 'Resolved').slice().sort((a, b) =>
          (Date.parse(b.created_at) || 0) - (Date.parse(a.created_at) || 0)) };
      const resolutions = { ...resolutionResponse, data: resolutionResponse.data?.resolutions?.map(normalizeReport) };
      const homeCommunity = { ...communityFeed, data: communityFeed.data && { ...communityFeed.data,
        posts: [...(communityFeed.data.posts || [])].sort((a, b) => Number(Boolean(b.official)) - Number(Boolean(a.official))) } };
      const openSignIn = () => {
        exploreSignIn.current = false;
        communitySignIn.current = false;
        afterSignIn.current = null;
        setAuthMode('login'); setAuthError(''); setSignIn(true);
      };
      const continueParticipation = callback => {
        openSignIn();
        communitySignIn.current = true;
        afterSignIn.current = callback || null;
      };
      const openPost = id => {
        if (id !== sharedPostId()) window.history.pushState({}, '', id ? postLink(id) : '/');
        setActivePost(id);
        setActiveTab('local-community');
        window.scrollTo(0, 0);
      };
      const navigate = destination => {
        if (destination === 'report') setReportVisited(true);
        if (destination === 'track') {
          trackingRequest.current?.abort();
          setTrackingBusy(false);
          setSelectedReport(null); setSubmittedReportId(''); setTrackingError('');
        }
        if (['admin', 'contractor'].includes(destination) && workspace !== destination) {
          if (!authUser) openSignIn();
          return;
        }
        if (sharedPostId()) {
          window.history.replaceState({}, '', '/');
          setActivePost('');
        }
        const needsPublicReports = !cityId && ['landing', 'map'].includes(destination);
        if (activeTab !== destination && (needsPublicReports || ['community', 'admin', 'contractor'].includes(destination))) {
          void refreshData(authUser);
        }
        setActiveTab(destination);
      };

      return (
        <div className={`uf-app civic-app min-h-screen flex flex-col ${publicMap ? 'uf-app--map' : ''} ${workspace === activeTab ? 'civic-app--workspace' : ''}`} style={civicStyle}>
          <a href="#main-content" className="skip-link">Skip to main content</a>
          <CivicShell active={activeTab} navigate={navigate} user={authUser} role={role} workspace={workspace}
            sessionLoading={sessionLoading} onSignIn={openSignIn} onLogout={logout} onTrack={trackById} onPost={openPost}
            onSearch={text => { setMapSearch({ text }); navigate('map'); }} />
          {signIn && <CivicSignIn mode={authMode} setMode={mode => { setAuthMode(mode); setAuthError(''); }}
            form={authForm} setForm={setAuthForm} submit={authenticate} busy={authBusy} error={authError}
            onClose={() => { afterSignIn.current = null; setSignIn(false); }} />}

          <div role="status">{toast && <div className="civic-toast"><Icon name="alert-circle" /><span>{toast}</span></div>}</div>

          {/* MAIN BODY ROUTING */}
          <main id="main-content" className={`uf-route-${activeTab} flex-1 ${professional ? 'uf-operations-main' : ''}`} tabIndex="-1">
            {/* 1. LANDING PAGE */}
            {activeTab === 'landing' && (
              <CitizenHome location={location} issues={homeIssues} impact={impact} resolutions={resolutions} community={homeCommunity}
                onReport={() => navigate('report')} onMap={() => navigate('map')} onTracking={() => navigate('track')}
                onTrack={openTracking} navigate={navigate} preview={<Suspense fallback={mapFallback}>
                  <MapPreview reports={previewReports} city={location.city} onTrack={openTracking} />
                </Suspense>}
              />
            )}
            {activeTab === 'local-community' && <Suspense fallback={<p className="civic-state" role="status">Loading Community…</p>}>
              <Community location={location} user={authUser} postId={activePost}
                onSignIn={continueParticipation} onPostLink={openPost} onTrack={trackById} onEscrow={() => navigate('community')} />
            </Suspense>}
            {activeTab === 'activity' && <Suspense fallback={<p className="civic-state" role="status">Loading Activity…</p>}>
              <Activity location={location} user={authUser} onSignIn={() => continueParticipation()}
                onTrack={trackById} onPostLink={openPost} onTracking={() => navigate('track')} />
            </Suspense>}

            {(activeTab === 'report' || reportVisited) && <Suspense fallback={activeTab === 'report' ? <p className="civic-state" role="status">Loading report form…</p> : null}>
              <ReportFlow active={activeTab === 'report'} cities={location.catalog.cities} currentCity={location.city}
                sessionLoading={sessionLoading} onExit={() => navigate('map')} onSubmitted={reportSubmitted} />
            </Suspense>}

            {activeTab === 'track' && submittedReportId && (
              <section className="report-receipt" aria-labelledby="report-success-title">
                <Icon name="circle-check" />
                <h1 id="report-success-title">Report submitted</h1>
                <p>Save this public report ID to check progress anytime.</p>
                {linkedReportCount > 1 && <p>UrbanFix linked your report with other reports of the same issue.</p>}
                <div><span>Your report ID</span><strong>{submittedReportId}</strong></div>
                <div className="report-receipt-actions">
                  <CivicButton onClick={async () => {
                    try { await navigator.clipboard.writeText(submittedReportId); showToast('Report ID copied.'); }
                    catch { showToast('Clipboard unavailable. Select the report ID to copy it.'); }
                  }}>Copy report ID</CivicButton>
                  <CivicButton className="report-primary" onClick={() => setSubmittedReportId('')}>Track this report</CivicButton>
                  <CivicButton onClick={() => navigate('map')}>Return to Explore</CivicButton>
                </div>
              </section>
            )}

            {activeTab === 'track' && !submittedReportId && !selectedReport && (
              <TrackingSearch query={trackingQuery} setQuery={setTrackingQuery} onFind={trackById} busy={trackingBusy} error={trackingError}
                onExample={publicReports.length || demoEnabled ? () => {
                  const report = publicReports.find(item => item.status === 'Resolved') || publicReports[0];
                  if (report) openTracking(report);
                  else openJudgeDemo();
                } : undefined} />
            )}
            {activeTab === 'track' && !submittedReportId && selectedReport && (
              <ReportTracking key={selectedReport.id} report={selectedReport}
                search={{ query: trackingQuery, setQuery: setTrackingQuery, onFind: trackById, busy: trackingBusy, error: trackingError }}
                onShare={shareTracking} onAffected={markAffected} onApprove={approveResolution} onRate={rateContractor}
                canApprove={role === 'administrator'}
                canRate={Boolean(selectedReport.afterImage && selectedReport.assigned_contractor_id
                  && (workspace === 'admin' || sessionStorage.getItem(`urbanfix-reporter-${selectedReport.id}`)))} />
            )}

            {/* 4. PUBLIC CIVIC MAP */}
            {publicMap && (
              <Suspense fallback={mapFallback}>
                <PublicMap reports={publicCityReports} dataState={cityId ? cityIssues.state : reportDataState} truncated={cityId ? Boolean(cityIssues.data?.pagination?.has_more) : reportsTruncated} cityScope={location.city} cityCatalog={location.catalog.cities} onCityChange={location.choose} shellSearch={mapSearch}
                  normalize={normalizeReport} memory={publicMapMemory} onTrack={openTracking} onShare={shareTracking}
                  user={authUser} role={role} onSignIn={() => { openSignIn(); exploreSignIn.current = true; }}
                  onUpdate={updated => setReports(current => current.map(report => report.id === updated.id ? updated : report))}
                  onRetry={cityId ? cityIssues.retry : () => refreshData()} demoEnabled={demoEnabled}
                />
              </Suspense>
            )}

            {/* 5. COMMUNITY ACTION (YOUTH MICRO-MAINTENANCE) */}
            {activeTab === 'community' && (
              <div className="max-w-4xl mx-auto px-4 py-8 sm:py-12 space-y-7 reveal-up">
                <div className="glass-panel border border-slate-800 p-6 sm:p-7 rounded-3xl shadow-xl">
                  <div className="text-[10px] font-mono tracking-widest text-brand-400 font-bold uppercase">SUPERVISED COMMUNITY ACTION</div>
                  <h1 className="text-xl sm:text-2xl font-extrabold text-white mt-1 tracking-tight">Propose Low-Risk Micro-Maintenance</h1>
                  <p className="text-xs sm:text-sm text-slate-400 mt-1 leading-relaxed">
                    Only low-risk cleanup and neighborhood beautification tasks appear here. High-voltage, deep trenches, and hazardous tasks are restricted to certified municipal crews.
                  </p>
                </div>

                {!authUser ? (
                  <CivicButton onClick={openSignIn}>Sign in to submit a repair proposal</CivicButton>
                ) : role !== 'citizen' ? (
                  <div className="glass-panel border border-slate-800 rounded-3xl p-8 text-center space-y-4">
                    <p className="text-sm text-slate-300">The current active account is not registered as a youth worker.</p>
                    <button onClick={logout} className="px-5 py-2.5 rounded-xl glass-card border border-slate-700 text-xs font-semibold text-slate-200 hover:text-white">
                      Log out
                    </button>
                  </div>
                ) : (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-4 glass-panel border border-brand-500/30 bg-brand-950/20 rounded-2xl p-4 sm:p-5">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-bold text-white">{authUser.name}</span>
                          <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-[10px] font-mono text-emerald-300 font-bold">
                            VERIFIED CITIZEN
                          </span>
                        </div>
                        <div className="text-xs text-slate-400 mt-0.5 font-mono">{authUser.email} · Proposals & proof linked to escrow balance</div>
                      </div>
                      <button onClick={logout} className="px-4 py-2 rounded-xl glass-card border border-slate-700 hover:border-slate-600 text-xs font-semibold text-slate-300">
                        Log out
                      </button>
                    </div>

                    <div className="grid grid-cols-3 gap-2.5 text-center text-xs font-mono">
                      <div className="rounded-2xl glass-card p-3 border border-slate-800">
                        <span className="text-brand-400 font-bold block text-sm">01</span> Submit Plan & Estimate
                      </div>
                      <div className="rounded-2xl glass-card p-3 border border-slate-800">
                        <span className="text-amber-400 font-bold block text-sm">02</span> Authority Escrow Lock
                      </div>
                      <div className="rounded-2xl glass-card p-3 border border-slate-800">
                        <span className="text-emerald-400 font-bold block text-sm">03</span> After Photo & Payout
                      </div>
                    </div>

                    <div className="grid md:grid-cols-2 gap-6">
                      {/* PROPOSAL FORM */}
                      <div className="glass-panel border border-slate-800 rounded-3xl p-6 space-y-4 shadow-xl">
                        <h2 className="text-sm font-bold text-white font-mono uppercase tracking-wider">Submit New Proposal</h2>
                        <select 
                          value={repairForm.complaint_id} 
                          onChange={e => setRepairForm({...repairForm, complaint_id: e.target.value})} 
                          className="w-full glass-input rounded-xl p-3 text-xs sm:text-sm text-white"
                        >
                          <option value="" className="bg-slate-900">Select an eligible low-risk task</option>
                          {reports.filter(r => r.status !== 'Resolved' && r.volunteer_eligible === true).map(r => (
                            <option key={r.id} value={r.id} className="bg-slate-900">{r.id} · {r.category} · {r.location}</option>
                          ))}
                        </select>
                        <div className="grid sm:grid-cols-2 gap-3">
                          <input 
                            type="number" 
                            min="1" 
                            value={repairForm.estimated_price} 
                            onChange={e => setRepairForm({...repairForm, estimated_price: e.target.value})} 
                            placeholder="Estimate (PKR)" 
                            className="min-w-0 glass-input rounded-xl p-3 text-xs sm:text-sm text-white"
                          />
                          <input 
                            type="number" 
                            min="1" 
                            value={repairForm.estimated_hours} 
                            onChange={e => setRepairForm({...repairForm, estimated_hours: e.target.value})} 
                            placeholder="Hours required" 
                            className="min-w-0 glass-input rounded-xl p-3 text-xs sm:text-sm text-white"
                          />
                        </div>
                        <textarea 
                          rows="4" 
                          value={repairForm.plan} 
                          onChange={e => setRepairForm({...repairForm, plan: e.target.value})} 
                          placeholder="Detail materials needed, safe tools, clean-up steps, and expected completion result..." 
                          className="w-full glass-input rounded-xl p-3 text-xs sm:text-sm text-white"
                        />
                        <button 
                          onClick={submitRepairRequest} 
                          disabled={!repairForm.complaint_id || repairForm.plan.length < 10 || !repairForm.estimated_price} 
                          className="w-full py-3.5 rounded-2xl bg-brand-700 hover:bg-brand-800 disabled:opacity-40 text-brand-on font-bold text-sm transition-colors"
                        >
                          Send Proposal to Authority
                        </button>
                      </div>

                      {/* PROPOSAL HISTORY */}
                      <div className="space-y-3.5">
                        <h2 className="text-sm font-bold text-white font-mono uppercase tracking-wider">Your Proposal Ledger</h2>
                        {repairRequests.length ? repairRequests.slice().reverse().map(req => (
                          <div key={req.request_id} className="glass-card border border-slate-800/80 rounded-2xl p-4 sm:p-5 space-y-3">
                            <div className="flex justify-between gap-3">
                              <div>
                                <div className="font-mono text-brand-400 text-xs font-bold">{req.request_id} · {req.complaint_id}</div>
                                <div className="text-sm font-bold text-white mt-0.5">{req.issue_title || req.applicant_name}</div>
                              </div>
                              <span className="text-[10px] text-amber-400 font-mono font-bold bg-amber-500/10 border border-amber-500/30 px-2 py-0.5 rounded-full h-fit">
                                {req.status}
                              </span>
                            </div>
                            <div className="text-xs text-slate-400 font-mono">
                              Budget: PKR {Number(req.estimated_price).toLocaleString()} · {req.estimated_hours}h
                            </div>
                            {req.admin_note && (
                              <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-2.5 text-xs text-slate-300">
                                <span className="text-slate-500 font-mono text-[10px] block">AUTHORITY NOTE</span> {req.admin_note}
                              </div>
                            )}
                            {req.status === 'Approved - Awaiting Work' && (
                              <label className="block cursor-pointer text-center text-xs px-4 py-2.5 rounded-xl bg-emerald-500/15 text-emerald-300 border border-emerald-500/40 hover:bg-emerald-500/25 transition-colors font-bold">
                                📷 Upload Required After-Repair Photo
                                <input type="file" accept="image/jpeg,image/png,image/webp" capture="environment" className="hidden" onChange={e => submitProofFile(req, e.target.files?.[0])} />
                              </label>
                            )}
                            {req.proof && (
                              <div className="flex gap-3 items-center glass-panel p-2.5 rounded-xl border border-slate-800">
                                <img src={absoluteMediaUrl(req.proof.after_image_url)} alt="Your after-repair proof" className="w-16 h-14 object-cover rounded-lg border border-slate-700" />
                                <span className="text-xs text-emerald-400 font-semibold">After photo uploaded for authority release.</span>
                              </div>
                            )}
                          </div>
                        )) : (
                          <div className="glass-card border border-slate-800 rounded-2xl p-8 text-center text-xs text-slate-400">
                            No repair proposals yet. Choose an open problem on the map to get started.
                          </div>
                        )}
                      </div>
                    </div>
                  </>
                )}
              </div>
            )}

            {/* 6. CONTRACTOR PORTAL */}
            {activeTab === 'contractor' && (workspace === 'contractor' ? <ContractorWorkspace jobs={contractorJobs}
              profile={contractorProfile} hasMore={contractorHasMore} state={contractorState}
              onRetry={()=>refreshData(authUser)} run={updateContractorJob} /> :
              <div className="civic-landing"><CivicButton onClick={openSignIn}>Sign in to your work account</CivicButton></div>)}

            {activeTab === 'admin' && (authority ? <OperationsShell label={role==='administrator'?'Administration':'Authority'}
              title={authorityTitle} subtitle={adminView==='overview' ? 'Review priorities, verify work and monitor cases in your jurisdiction.' : undefined}
              pages={authorityPages} view={['whatsapp','funding'].includes(adminView)?'management':adminView} onView={chooseAuthority}>
              {adminView==='overview' && (operationState==='ready' ? <>
                <AuthoritySummary reports={operationalReports} overview={operationOverview}
                  insight={dashboard.data?.insight} onMetric={openMetric} onInspect={report=>setCaseId(report.id)}>
                  <section className="operations-panel operations-overview-map">
                    <div className="operations-section-title"><h2>Live reports map</h2><CivicButton onClick={()=>chooseAuthority('map')}>Open spatial map</CivicButton></div>
                    <AuthoritySpatial reports={operationalReports} camera={authorityCamera} normalize={normalizeReport}
                      filterReports={filterAdminReports} onInspect={report=>setCaseId(report.id)} overview />
                  </section>
                </AuthoritySummary>
              </> : <CivicState state={operationState} onRetry={()=>refreshData(authUser)} />)}
              {['queue','map','review','proofs'].includes(adminView) && <>
                <OperationsFilters key={adminView} filters={queueFilters} search={searchQuery} onSearch={setSearchQuery}
                  onChange={setQueueFilters} reset={resetQueueFilters} categories={reportCategories} open={adminView!=='map'} />
                {operationTruncated && <p className="operations-note">Showing the latest available cases in your scope.</p>}
                {operationState!=='ready' ? <CivicState state={operationState} onRetry={()=>refreshData(authUser)} />
                  : adminView==='map' ? <AuthoritySpatial reports={filteredAdminReports} camera={authorityCamera}
                    normalize={normalizeReport} filterReports={filterAdminReports} onInspect={report=>setCaseId(report.id)} />
                  : <OperationsQueue heading="Cases" rows={displayedAdminReports} onInspect={report=>setCaseId(report.id)} />}
              </>}
              {adminView==='contractors' && <ContractorDirectory contractors={contractors} administrator={role==='administrator'}
                onApprove={approveContractor} offers={operationalOffers} />}
              {adminView==='updates' && <Suspense fallback={<CivicState state="loading" />}>
                <Community location={location} user={authUser} onSignIn={continueParticipation} onPostLink={openPost} onTrack={trackById} workspace />
              </Suspense>}
              {adminView==='management' && <Management administrator={role==='administrator'} contractors={contractors}
                cities={location.catalog.cities} view={item=>item==='overdue'?openMetric(item):chooseAuthority(item)} />}
              {adminView==='whatsapp' && <WhatsAppOverview reports={operationalReports} />}
              {adminView==='funding' && <EscrowWorkspace requests={repairRequests} administrator={role==='administrator'}
                decide={decideRepair} release={releaseFunds} />}
              {caseId && <CaseWorkspace key={caseId} id={caseId} role={role} normalize={normalizeReport} nextStatus={nextOperationalStatus}
                onClose={()=>setCaseId('')} onRefresh={refreshOperations} revision={operationRevision} proofFirst={adminView==='proofs'}
                onReview={report=>{setReviewError('');setReviewReport(report);}} />}
            </OperationsShell> : <div className="civic-landing"><CivicButton onClick={openSignIn}>Sign in to your work account</CivicButton></div>)}

          </main>

          {/* FOOTER */}
          {!publicMap && !professional && <footer className="border-t border-slate-800/80 bg-slate-950 py-6 mb-16 lg:mb-0">
            <div className="max-w-7xl mx-auto px-4 sm:px-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-slate-400">
              <span className="civic-wordmark civic-wordmark--footer">
                <img src="/assets/urbanfix-wordmark.png" width="720" height="240" alt="UrbanFix" loading="lazy" />
              </span>
              <div className="flex items-center gap-4">
                <button onClick={() => setActiveTab('community')} className="hover:text-brand-400">Community cleanup</button>
                {workspace === 'contractor' && <button onClick={() => navigate('contractor')} className="hover:text-brand-400">Contractor workspace</button>}
                {['admin', 'contractor', 'community'].includes(activeTab) && <button onClick={() => setDarkMode(value => !value)}>{darkMode ? 'Use light theme' : 'Use dark theme'}</button>}
              </div>
            </div>
          </footer>}
          <ReviewDialog report={reviewReport} busy={reviewBusy} error={reviewError} onClose={() => !reviewBusy && setReviewReport(null)} onConfirm={confirmHumanReview} />
        </div>
      );
    }
