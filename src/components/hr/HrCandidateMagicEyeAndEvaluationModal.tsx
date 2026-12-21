import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Eye,
  FileText,
  Upload,
  CheckCircle2,
  ClipboardCheck,
  MessageSquare,
  Mail,
  Send,
  Copy,
  Download,
  Trash2,
  Plus,
  X,
  Columns,
  Printer,
  Sparkles,
  UserCheck,
  FolderUp,
} from 'lucide-react';
import {
  type HrInterviewCandidateRow,
  type HrInterviewScheduleConfig,
  type InterviewQualificationStatus,
  type CandidateMessageIntent,
  buildInterviewWhatsAppLink,
  buildCandidateEmailPreview,
  getCandidateMessageKindLabelAr,
} from '../../services/hrInterviewSchedulerEngine';
import {
  type InterviewEvaluationTypeCode,
  type InterviewEvaluationTemplate,
  type CandidateInterviewEvaluation,
  type EvaluationFinalRecommendation,
  type MatchedCvUploadItem,
  type StoredCvBinaryPayload,
  INTERVIEW_TYPE_PRESETS,
  loadCandidateCvBinary,
  saveCandidateCvBinary,
  deleteCandidateCvBinary,
  extractDocumentTextUniversal,
  parseAndMatchUploadedCvs,
  extractQuestionsFromDocumentFile,
  extractQuestionsFromRawText,
  buildInitialCandidateEvaluation,
  recalculateCandidateEvaluation,
  mapRecommendationToQualificationStatus,
} from '../../services/hrInterviewCvAndEvaluationEngine';
import { cryptoRandomInt } from '../../utils/securitySanitizers';

function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// ─── Helper: DataURL -> Object URL for crisp native PDF/Image iframe rendering ─

function dataUrlToBlobUrl(dataUrl: string): string | null {
  try {
    const commaIdx = dataUrl.indexOf(',');
    if (commaIdx < 0) return null;
    const header = dataUrl.slice(0, commaIdx);
    const b64 = dataUrl.slice(commaIdx + 1);
    const mimeMatch = header.match(/data:([^;]+)/);
    const mime = mimeMatch ? mimeMatch[1] : 'application/octet-stream';
    const binary = atob(b64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    const blob = new Blob([bytes], { type: mime });
    return URL.createObjectURL(blob);
  } catch {
    return null;
  }
}

// ============================================================================
// 1. Magic Eye Unified Modal: CV Preview + Split View + Evaluation Scorecard + Invite Preview
// ============================================================================

export type MagicEyeActiveTab = 'cv' | 'evaluation' | 'message';

export interface HrCandidateMagicEyeModalProps {
  candidate: HrInterviewCandidateRow;
  config: HrInterviewScheduleConfig;
  companyName: string;
  stageNameAr: string;
  stageNumber: number;
  initialTab?: MagicEyeActiveTab;
  templates: InterviewEvaluationTemplate[];
  onClose: () => void;
  onUpdateCandidate: (id: string, patch: Partial<HrInterviewCandidateRow>) => void;
  onOpenQuestionBankModal: (typeCode?: InterviewEvaluationTypeCode) => void;
  onSendWhatsApp: (cand: HrInterviewCandidateRow, kind?: CandidateMessageIntent) => void;
  onSendEmail: (cand: HrInterviewCandidateRow, kind?: CandidateMessageIntent) => void;
  onSendBoth: (cand: HrInterviewCandidateRow, kind?: CandidateMessageIntent) => void;
  onNotify: (n: { type: 'success' | 'info' | 'warning' | 'error'; title: string; message: string }) => void;
}

export const HrCandidateMagicEyeModal: React.FC<HrCandidateMagicEyeModalProps> = ({
  candidate,
  config,
  companyName,
  stageNameAr,
  stageNumber,
  initialTab = 'cv',
  templates,
  onClose,
  onUpdateCandidate,
  onOpenQuestionBankModal,
  onSendWhatsApp,
  onSendEmail,
  onSendBoth,
  onNotify,
}) => {
  const [activeTab, setActiveTab] = useState<MagicEyeActiveTab>(initialTab);
  const [messageIntentOverride, setMessageIntentOverride] =
    useState<CandidateMessageIntent>('auto');
  const [splitCvAndEval, setSplitCvAndEval] = useState<boolean>(false);
  const [cvPayload, setCvPayload] = useState<StoredCvBinaryPayload | null>(null);
  const [cvBlobUrl, setCvBlobUrl] = useState<string | null>(null);
  const [isLoadingCv, setIsLoadingCv] = useState<boolean>(false);
  const singleCvInputRef = useRef<HTMLInputElement | null>(null);
  const inlineQuestionDocRef = useRef<HTMLInputElement | null>(null);

  // Evaluation State (automatically selects uploaded Question Bank template when present)
  const defaultTemplate =
    templates.find((t) => t.typeCode === 'CUSTOM' && Boolean(t.sourceDocumentName)) ||
    templates.find((t) => Boolean(t.sourceDocumentName)) ||
    templates[0];
  const [evalDraft, setEvalDraft] = useState<CandidateInterviewEvaluation>(() => {
    if (candidate.evaluationCard) {
      return candidate.evaluationCard;
    }
    return buildInitialCandidateEvaluation(
      candidate,
      defaultTemplate,
      config.defaultInterviewer || 'لجنة الموارد البشرية'
    );
  });
  const [newInlineQuestionText, setNewInlineQuestionText] = useState('');

  const activeTemplateForEval = useMemo(
    () =>
      templates.find((t) => t.typeCode === evalDraft.interviewTypeCode) ||
      templates[0],
    [templates, evalDraft.interviewTypeCode]
  );

  // Hydrate binary CV from IndexedDB
  useEffect(() => {
    let active = true;
    let currentObjectUrl: string | null = null;

    if (!candidate.cvStorageId) {
      setCvPayload(null);
      setCvBlobUrl(null);
      return;
    }

    setIsLoadingCv(true);
    void loadCandidateCvBinary(candidate.cvStorageId)
      .then((loaded) => {
        if (!active) return;
        setCvPayload(loaded);
        if (loaded?.dataUrl) {
          currentObjectUrl = dataUrlToBlobUrl(loaded.dataUrl);
          setCvBlobUrl(currentObjectUrl);
        } else {
          setCvBlobUrl(null);
        }
      })
      .finally(() => {
        if (active) setIsLoadingCv(false);
      });

    return () => {
      active = false;
      if (currentObjectUrl) {
        URL.revokeObjectURL(currentObjectUrl);
      }
    };
  }, [candidate.cvStorageId]);

  const handleSwitchInterviewType = (nextType: InterviewEvaluationTypeCode) => {
    const targetTpl = templates.find((t) => t.typeCode === nextType) || defaultTemplate;
    const rebuilt = buildInitialCandidateEvaluation(
      candidate,
      targetTpl,
      evalDraft.evaluatorName || config.defaultInterviewer
    );
    setEvalDraft({
      ...rebuilt,
      currentSalarySar: evalDraft.currentSalarySar,
      expectedSalarySar: evalDraft.expectedSalarySar,
      noticePeriodDays: evalDraft.noticePeriodDays,
      englishProficiency: evalDraft.englishProficiency,
      computerProficiency: evalDraft.computerProficiency,
      strengthsNotes: evalDraft.strengthsNotes,
      concernsNotes: evalDraft.concernsNotes,
    });
  };

  const handleInlineUploadQuestionsDoc = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const { fileName, questions } = await extractQuestionsFromDocumentFile(file);
    if (questions.length === 0) {
      onNotify({
        type: 'warning',
        title: 'لم يتم العثور على أسئلة في المستند',
        message: 'تأكد من احتواء الملف على أسئلة مرقمة أو منتهية بعلامة استفهام.',
      });
      return;
    }

    setEvalDraft((prev) =>
      recalculateCandidateEvaluation(
        {
          ...prev,
          sourceQuestionDocName: fileName,
          questionScores: questions.map((q) => ({
            questionId: q.id,
            questionText: q.questionText,
            categoryLabel: q.categoryLabel,
            expectedHint: q.expectedHint,
            redFlagWarning: q.redFlagWarning,
            score: Math.round(q.maxScore * 0.8),
            maxScore: q.maxScore,
            answerNotes: '',
          })),
        },
        activeTemplateForEval?.questionsWeightPercent || 60
      )
    );

    onNotify({
      type: 'success',
      title: 'تم استخراج أسئلة المقابلة من المستند بنجاح',
      message: `تم استخراج ${questions.length} سؤال من (${fileName}) وإدراجها في بطاقة تقييم (${candidate.candidateName}).`,
    });
  };

  const handleUploadSingleCandidateCv = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const { rawText, mimeType, dataUrl } = await extractDocumentTextUniversal(file);
    const cvStorageId = `CV-${Date.now()}-${cryptoRandomInt(1000, 9999)}`;
    const payload: StoredCvBinaryPayload = {
      cvStorageId,
      fileName: file.name,
      mimeType,
      fileSize: file.size,
      dataUrl,
      extractedText: rawText.slice(0, 60_000),
      uploadedAt: new Date().toISOString(),
    };
    await saveCandidateCvBinary(payload);
    if (candidate.cvStorageId) {
      await deleteCandidateCvBinary(candidate.cvStorageId);
    }

    const summary = rawText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length >= 4)
      .slice(0, 10)
      .join('\n')
      .slice(0, 700);

    onUpdateCandidate(candidate.id, {
      cvStorageId,
      cvFileName: file.name,
      cvMimeType: mimeType,
      cvFileSize: file.size,
      cvMatchConfidence: 100,
      cvMatchReasonAr: 'مرفق يدوياً للمرشح',
      cvExtractedSummary: summary,
    });

    onNotify({
      type: 'success',
      title: 'تم ربط السيرة الذاتية بالمرشح',
      message: `تم إرفاق (${file.name}) بملف المرشح (${candidate.candidateName}) بنجاح.`,
    });
  };

  const handleRemoveCandidateCv = async () => {
    if (candidate.cvStorageId) {
      await deleteCandidateCvBinary(candidate.cvStorageId);
    }
    onUpdateCandidate(candidate.id, {
      cvStorageId: undefined,
      cvFileName: undefined,
      cvMimeType: undefined,
      cvFileSize: undefined,
      cvMatchConfidence: undefined,
      cvMatchReasonAr: undefined,
      cvExtractedSummary: undefined,
    });
    setCvPayload(null);
    setCvBlobUrl(null);
  };

  const updateQuestionScore = (idx: number, scoreVal: number, notesVal?: string) => {
    setEvalDraft((prev) => {
      const nextQ = prev.questionScores.map((q, i) =>
        i === idx
          ? {
              ...q,
              score: Math.max(0, Math.min(q.maxScore, scoreVal)),
              answerNotes: notesVal !== undefined ? notesVal : q.answerNotes,
            }
          : q
      );
      return recalculateCandidateEvaluation(
        { ...prev, questionScores: nextQ },
        activeTemplateForEval?.questionsWeightPercent || 60
      );
    });
  };

  const updateGeneralCriterionScore = (idx: number, scoreVal: number) => {
    setEvalDraft((prev) => {
      const nextG = prev.generalScores.map((g, i) =>
        i === idx ? { ...g, score: Math.max(0, Math.min(g.maxScore, scoreVal)) } : g
      );
      return recalculateCandidateEvaluation(
        { ...prev, generalScores: nextG },
        activeTemplateForEval?.questionsWeightPercent || 60
      );
    });
  };

  const handleAddInlineQuestion = () => {
    const text = newInlineQuestionText.trim();
    if (!text) return;
    setEvalDraft((prev) =>
      recalculateCandidateEvaluation(
        {
          ...prev,
          questionScores: [
            ...prev.questionScores,
            {
              questionId: `Q-INLINE-${Date.now()}`,
              questionText: text,
              score: 8,
              maxScore: 10,
              answerNotes: '',
            },
          ],
        },
        activeTemplateForEval?.questionsWeightPercent || 60
      )
    );
    setNewInlineQuestionText('');
  };

  const handleSaveScorecard = () => {
    const finalized: CandidateInterviewEvaluation = {
      ...evalDraft,
      evaluatedAt: new Date().toISOString(),
    };
    const nextQualStatus: InterviewQualificationStatus = mapRecommendationToQualificationStatus(
      finalized.recommendation
    );
    const summaryNote = `[${finalized.interviewTypeTitleAr}: ${finalized.overallScorePercent}%] ${
      finalized.strengthsNotes || finalized.concernsNotes || ''
    }`.trim();

    onUpdateCandidate(candidate.id, {
      evaluationCard: finalized,
      evaluationScore: finalized.overallScorePercent,
      evaluationNotes: summaryNote,
      qualificationStatus: nextQualStatus,
    });

    onNotify({
      type: 'success',
      title: 'تم حفظ ملف تقييم المقابلة للمرشح',
      message: `اعتُمدت نتيجة (${candidate.candidateName}) بنسبة ${finalized.overallScorePercent}% وتحديث حالته في الجدول.`,
    });
  };

  const handlePrintCandidateScorecard = () => {
    const win = window.open('', '_blank', 'width=920,height=800');
    if (!win) return;
    try {
      win.opener = null;
    } catch {
      // ignore read-only opener
    }
    const recLabels: Record<EvaluationFinalRecommendation, string> = {
      hire_immediately: 'تعيين فوري',
      qualify_next_stage: 'تأهيل للمرحلة التالية',
      waitlist: 'قائمة احتياط',
      reject: 'استبعاد / اعتذار',
    };
    const questionsHtml = evalDraft.questionScores
      .map(
        (q, i) => `
        <tr>
          <td style="padding:8px;border:1px solid #e0e0e0;text-align:center;">${i + 1}</td>
          <td style="padding:8px;border:1px solid #e0e0e0;font-weight:bold;">${escapeHtml(q.questionText)}</td>
          <td style="padding:8px;border:1px solid #e0e0e0;text-align:center;font-family:monospace;">${escapeHtml(q.score)} / ${escapeHtml(q.maxScore)}</td>
          <td style="padding:8px;border:1px solid #e0e0e0;color:#555;">${escapeHtml(q.answerNotes || '—')}</td>
        </tr>`
      )
      .join('');
    const generalHtml = evalDraft.generalScores
      .map(
        (g) => `
        <tr>
          <td style="padding:8px;border:1px solid #e0e0e0;font-weight:bold;">${escapeHtml(g.labelAr)}</td>
          <td style="padding:8px;border:1px solid #e0e0e0;text-align:center;font-family:monospace;">${escapeHtml(g.score)} / ${escapeHtml(g.maxScore)}</td>
        </tr>`
      )
      .join('');

    const safeExpectedSalary = evalDraft.expectedSalarySar
      ? `${escapeHtml(evalDraft.expectedSalarySar.toLocaleString())} ⃁`
      : '—';

    win.document.write(`<!DOCTYPE html>
      <html dir="rtl" lang="ar">
      <head>
        <meta charset="utf-8" />
        <title>بطاقة تقييم مقابلة — ${escapeHtml(candidate.candidateName)}</title>
        <style>
          body { font-family: Tahoma, Arial, sans-serif; color: #141414; padding: 28px; line-height: 1.6; }
          h1, h2, h3 { margin: 0 0 8px; }
          table { width: 100%; border-collapse: collapse; margin: 12px 0 20px; font-size: 13px; }
          .box { border: 1px solid #141414; border-radius: 14px; padding: 14px; margin-bottom: 16px; background: #f9f9f9; }
        </style>
      </head>
      <body>
        <div class="box">
          <h2>${escapeHtml(companyName)} — بطاقة تقييم مقابلة شخصية</h2>
          <div><strong>المرشح:</strong> ${escapeHtml(candidate.candidateName)} &nbsp;|&nbsp; <strong>الوظيفة:</strong> ${escapeHtml(candidate.jobTitle)} &nbsp;|&nbsp; <strong>المرحلة:</strong> ${escapeHtml(stageNameAr)}</div>
          <div><strong>نوع المعاينة:</strong> ${escapeHtml(evalDraft.interviewTypeTitleAr)} &nbsp;|&nbsp; <strong>النسبة النهائية:</strong> ${escapeHtml(evalDraft.overallScorePercent)}% &nbsp;|&nbsp; <strong>التوصية:</strong> ${escapeHtml(recLabels[evalDraft.recommendation] || evalDraft.recommendation)}</div>
          <div><strong>الراتب المتوقع:</strong> ${safeExpectedSalary} &nbsp;|&nbsp; <strong>جاهزية المباشرة:</strong> ${escapeHtml(evalDraft.noticePeriodDays || '—')} &nbsp;|&nbsp; <strong>المُقيّم:</strong> ${escapeHtml(evalDraft.evaluatorName)}</div>
        </div>
        <h3>أولاً: تقييم أسئلة المقابلة (${escapeHtml(evalDraft.questionsEarned)} / ${escapeHtml(evalDraft.questionsMax)})</h3>
        <table>
          <thead style="background:#f3f3f3;">
            <tr><th>#</th><th>السؤال</th><th>الدرجة</th><th>ملخص إجابة المرشح</th></tr>
          </thead>
          <tbody>${questionsHtml}</tbody>
        </table>
        <h3>ثانياً: المعايير الشخصية والمهنية العامة (${escapeHtml(evalDraft.generalEarned)} / ${escapeHtml(evalDraft.generalMax)})</h3>
        <table>
          <thead style="background:#f3f3f3;">
            <tr><th>المعيار</th><th>الدرجة</th></tr>
          </thead>
          <tbody>${generalHtml}</tbody>
        </table>
        <div class="box">
          <div><strong>نقاط القوة:</strong> ${escapeHtml(evalDraft.strengthsNotes || '—')}</div>
          <div><strong>ملاحظات / تحفظات اللجنة:</strong> ${escapeHtml(evalDraft.concernsNotes || '—')}</div>
        </div>
        <script>window.onload = function(){ window.print(); };</script>
      </body>
      </html>`);
    win.document.close();
  };

  const waPreview = useMemo(
    () =>
      buildInterviewWhatsAppLink(candidate, config, companyName, {
        stageNameAr,
        stageNumber,
        messageKind: messageIntentOverride,
      }),
    [candidate, config, companyName, stageNameAr, stageNumber, messageIntentOverride]
  );

  const emailPreview = useMemo(
    () =>
      buildCandidateEmailPreview(candidate, config, companyName, {
        stageNameAr,
        stageNumber,
        messageKind: messageIntentOverride,
      }),
    [candidate, config, companyName, stageNameAr, stageNumber, messageIntentOverride]
  );

  // Render CV Pane (reusable in single tab or Split View)
  const renderCvViewerPane = () => {
    const isPdf =
      (cvPayload?.mimeType || candidate.cvMimeType || '').includes('pdf') ||
      (candidate.cvFileName || '').toLowerCase().endsWith('.pdf');
    const isImage = /^image\//i.test(cvPayload?.mimeType || candidate.cvMimeType || '');

    return (
      <div className="space-y-3 h-full flex flex-col">
        <input
          ref={singleCvInputRef}
          type="file"
          accept=".pdf,.docx,.doc,.png,.jpg,.jpeg,.webp,.txt"
          onChange={handleUploadSingleCandidateCv}
          className="hidden"
        />

        <div className="flex flex-wrap items-center justify-between gap-2 bg-[#f3f3f3] border border-[#e0e0e0] rounded-[16px] p-3">
          <div className="min-w-0">
            {candidate.cvFileName ? (
              <>
                <div className="font-bold text-[#141414] truncate text-xs flex items-center gap-1.5">
                  <FileText className="w-3.5 h-3.5 shrink-0" />
                  <span>{candidate.cvFileName}</span>
                  {candidate.cvMatchConfidence !== undefined && (
                    <span className="px-2 py-0.5 rounded-full bg-[#141414] text-[#ffffff] text-[10px] font-mono">
                      تطابق {candidate.cvMatchConfidence}%
                    </span>
                  )}
                </div>
                {candidate.cvMatchReasonAr && (
                  <div className="text-[10px] text-[#707070] mt-0.5">{candidate.cvMatchReasonAr}</div>
                )}
              </>
            ) : (
              <div className="text-xs font-bold text-[#707070]">
                لا توجد سيرة ذاتية مرفقة لهذا المرشح بعد
              </div>
            )}
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              onClick={() => singleCvInputRef.current?.click()}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[#141414] text-[#ffffff] text-[11px] font-bold cursor-pointer"
            >
              <Upload className="w-3 h-3" />
              <span>{candidate.cvFileName ? 'استبدال الـ CV' : 'رفع CV للمرشح'}</span>
            </button>

            {(cvBlobUrl || cvPayload?.dataUrl) && (
              <a
                href={cvBlobUrl || cvPayload?.dataUrl || '#'}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[#ffffff] border border-[#e0e0e0] text-[#141414] text-[11px] font-bold no-underline"
              >
                <Eye className="w-3 h-3" />
                <span>فتح في نافذة مستقلة</span>
              </a>
            )}

            {cvPayload?.dataUrl && (
              <a
                href={cvPayload.dataUrl}
                download={cvPayload.fileName}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[#ffffff] border border-[#e0e0e0] text-[#141414] text-[11px] font-bold no-underline"
              >
                <Download className="w-3 h-3" />
                <span>تنزيل</span>
              </a>
            )}

            {candidate.cvFileName && (
              <button
                type="button"
                onClick={() => void handleRemoveCandidateCv()}
                className="p-1.5 rounded-full bg-[#ffffff] border border-[#e0e0e0] text-[#707070] hover:text-[#141414] cursor-pointer"
                title="إزالة السيرة الذاتية"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {isLoadingCv ? (
          <div className="p-10 text-center text-xs text-[#707070] bg-[#f3f3f3] rounded-[18px]">
            جاري فتح ملف السيرة الذاتية...
          </div>
        ) : !candidate.cvFileName ? (
          <div
            onClick={() => singleCvInputRef.current?.click()}
            className="border-2 border-dashed border-[#e0e0e0] hover:border-[#141414] rounded-[20px] p-10 text-center space-y-2 cursor-pointer transition-colors"
          >
            <FileText className="w-8 h-8 text-[#141414] mx-auto" />
            <div className="text-xs font-bold text-[#141414]">
              اضغط لرفع السيرة الذاتية للمرشح ({candidate.candidateName})
            </div>
            <div className="text-[11px] text-[#707070]">
              يدعم ملفات PDF و Word (.docx) والصور والنصوص — أو استخدم زر (رفع ومطابقة السير الذاتية جماعياً) من الشريط الرئيسي
            </div>
          </div>
        ) : isPdf && (cvBlobUrl || cvPayload?.dataUrl) ? (
          <object
            data={cvBlobUrl || cvPayload?.dataUrl || undefined}
            type="application/pdf"
            aria-label={`CV - ${candidate.candidateName}`}
            className="w-full h-[470px] rounded-[18px] border border-[#e0e0e0] bg-[#ffffff]"
          >
            <iframe
              title={`CV - ${candidate.candidateName}`}
              src={cvBlobUrl || cvPayload?.dataUrl}
              className="w-full h-[470px] rounded-[18px] border border-[#e0e0e0] bg-[#ffffff]"
            />
          </object>
        ) : isImage && (cvBlobUrl || cvPayload?.dataUrl) ? (
          <div className="rounded-[18px] border border-[#e0e0e0] bg-[#f3f3f3] p-3 max-h-[470px] overflow-auto flex justify-center">
            <img
              src={cvBlobUrl || cvPayload?.dataUrl}
              alt={candidate.candidateName}
              className="max-w-full h-auto rounded-[12px]"
            />
          </div>
        ) : (
          <div className="rounded-[18px] border border-[#e0e0e0] bg-[#f3f3f3] p-4 max-h-[470px] overflow-y-auto space-y-2">
            <div className="text-[11px] font-bold text-[#141414]">
              النص المستخرج من السيرة الذاتية ({candidate.cvFileName}):
            </div>
            <pre className="whitespace-pre-wrap font-sans text-xs text-[#141414] leading-relaxed m-0">
              {cvPayload?.extractedText || candidate.cvExtractedSummary || 'ملف مرفق جاهز للتنزيل.'}
            </pre>
          </div>
        )}
      </div>
    );
  };

  // Render Evaluation Scorecard Pane
  const renderEvaluationPane = () => (
    <div className="space-y-4 text-xs">
      <input
        ref={inlineQuestionDocRef}
        type="file"
        accept=".docx,.pdf,.xlsx,.xls,.csv,.txt"
        onChange={handleInlineUploadQuestionsDoc}
        className="hidden"
      />

      {/* Interview Type Selector + Upload Question Document + Score Summary */}
      <div className="bg-[#f3f3f3] border border-[#e0e0e0] rounded-[18px] p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="font-bold text-[#141414]">نوع المعاينة:</span>
            <select
              value={evalDraft.interviewTypeCode}
              onChange={(e) =>
                handleSwitchInterviewType(e.target.value as InterviewEvaluationTypeCode)
              }
              className="h-9 rounded-full bg-[#ffffff] border border-[#e0e0e0] px-3 text-xs font-bold text-[#141414] focus:outline-none focus:border-[#141414]"
            >
              {INTERVIEW_TYPE_PRESETS.map((p) => (
                <option key={p.code} value={p.code}>
                  {p.labelAr}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => inlineQuestionDocRef.current?.click()}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[#ffffff] hover:bg-[#e0e0e0] border border-[#141414] text-[#141414] text-[11px] font-bold cursor-pointer"
            >
              <Upload className="w-3 h-3" />
              <span>رفع مستند الأسئلة واستخراجها</span>
            </button>

            <button
              type="button"
              onClick={() => onOpenQuestionBankModal(evalDraft.interviewTypeCode)}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[#ffffff] hover:bg-[#e0e0e0] border border-[#e0e0e0] text-[#141414] text-[11px] font-bold cursor-pointer"
            >
              <Sparkles className="w-3 h-3" />
              <span>إدارة بنك أسئلة النوع</span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            <span className="px-3.5 py-1.5 rounded-full bg-[#141414] text-[#ffffff] font-bold font-mono text-xs">
              النتيجة: {evalDraft.overallScorePercent}%
            </span>
          </div>
        </div>

        {evalDraft.sourceQuestionDocName && (
          <div className="text-[11px] text-[#707070]">
            المستند المصدر للأسئلة: <strong className="text-[#141414]">{evalDraft.sourceQuestionDocName}</strong>
          </div>
        )}
      </div>

      {/* Section A: Extracted Interview Questions */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between">
          <h4 className="text-xs font-bold text-[#141414] m-0">
            أولاً: تقييم إجابات المرشح على أسئلة المعاينة ({evalDraft.questionsEarned} /{' '}
            {evalDraft.questionsMax})
          </h4>
        </div>

        <div className="space-y-2.5 max-h-[300px] overflow-y-auto pr-1">
          {evalDraft.questionScores.map((q, idx) => (
            <div
              key={q.questionId}
              className="border border-[#e0e0e0] rounded-[16px] p-3 bg-[#ffffff] space-y-2"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="font-bold text-[#141414] leading-relaxed flex-1 space-y-1">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="inline-block font-mono text-[#707070]">{idx + 1}.</span>
                    {q.categoryLabel && (
                      <span className="px-2 py-0.5 rounded-full bg-[#f3f3f3] border border-[#e0e0e0] text-[#141414] text-[10px] font-bold">
                        {q.categoryLabel}
                      </span>
                    )}
                    <span>{q.questionText}</span>
                  </div>
                  {(q.expectedHint || q.redFlagWarning) && (
                    <div className="space-y-1 pt-0.5 font-normal text-[11px]">
                      {q.expectedHint && (
                        <div className="bg-[#f3f3f3] border border-[#e0e0e0] rounded-[10px] px-2.5 py-1 text-[#141414]">
                          <strong className="font-bold">الإجابة النموذجية المتوقعة:</strong>{' '}
                          {q.expectedHint}
                        </div>
                      )}
                      {q.redFlagWarning && (
                        <div className="bg-[#f0f0f0] border border-[#141414]/30 rounded-[10px] px-2.5 py-1 text-[#141414]">
                          <strong className="font-bold">علامة الخطر (Red Flag):</strong>{' '}
                          {q.redFlagWarning}
                        </div>
                      )}
                    </div>
                  )}
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  {[
                    { label: 'ممتاز', ratio: 1 },
                    { label: 'جيد جداً', ratio: 0.8 },
                    { label: 'متوسط', ratio: 0.6 },
                    { label: 'ضعيف', ratio: 0.3 },
                  ].map((preset) => {
                    const targetVal = Math.round(q.maxScore * preset.ratio);
                    const isSelected = q.score === targetVal;
                    return (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() => updateQuestionScore(idx, targetVal)}
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold cursor-pointer border ${
                          isSelected
                            ? 'bg-[#141414] text-[#ffffff] border-[#141414]'
                            : 'bg-[#f3f3f3] text-[#141414] border-[#e0e0e0]'
                        }`}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                  <div className="inline-flex items-center gap-1 bg-[#f0f0f0] rounded-full px-2 py-0.5 font-mono">
                    <input
                      type="number"
                      min={0}
                      max={q.maxScore}
                      value={q.score}
                      onChange={(e) => updateQuestionScore(idx, Number(e.target.value) || 0)}
                      className="w-10 bg-transparent text-center font-bold text-[#141414] focus:outline-none"
                    />
                    <span className="text-[#707070]">/ {q.maxScore}</span>
                  </div>
                </div>
              </div>
              <input
                type="text"
                value={q.answerNotes}
                onChange={(e) => updateQuestionScore(idx, q.score, e.target.value)}
                placeholder="ملخص إجابة المرشح أو ملاحظة اللجنة على هذا السؤال..."
                className="w-full h-8 rounded-[10px] bg-[#f3f3f3] px-2.5 text-[11px] text-[#141414] focus:outline-none focus:ring-1 focus:ring-[#141414]"
              />
            </div>
          ))}
        </div>

        {/* Add quick ad-hoc question during live interview */}
        <div className="flex items-center gap-2">
          <input
            type="text"
            value={newInlineQuestionText}
            onChange={(e) => setNewInlineQuestionText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                e.preventDefault();
                handleAddInlineQuestion();
              }
            }}
            placeholder="أضف سؤالاً إضافياً سُئل أثناء المقابلة..."
            className="flex-1 h-9 rounded-full bg-[#f0f0f0] px-3.5 text-xs text-[#141414] focus:outline-none focus:ring-1 focus:ring-[#141414]"
          />
          <button
            type="button"
            onClick={handleAddInlineQuestion}
            className="inline-flex items-center gap-1 px-3.5 h-9 rounded-full bg-[#f3f3f3] hover:bg-[#e0e0e0] border border-[#e0e0e0] text-[#141414] font-bold cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>إضافة سؤال</span>
          </button>
        </div>
      </div>

      {/* Section B: General Criteria & Operational Fields ("وباقي الأشياء") */}
      <div className="border-t border-[#e0e0e0] pt-3 space-y-3">
        <h4 className="text-xs font-bold text-[#141414] m-0">
          ثانياً: السمات المهنية، الملاءمة العامة، والبيانات التعاقدية ({evalDraft.generalEarned} /{' '}
          {evalDraft.generalMax})
        </h4>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {evalDraft.generalScores.map((g, idx) => (
            <div
              key={g.criterionId}
              className="flex items-center justify-between gap-2 bg-[#f3f3f3] border border-[#e0e0e0] rounded-[14px] px-3 py-2"
            >
              <span className="font-semibold text-[#141414] text-[11px]">{g.labelAr}</span>
              <div className="inline-flex items-center gap-1 bg-[#ffffff] border border-[#e0e0e0] rounded-full px-2 py-0.5 font-mono shrink-0">
                <input
                  type="number"
                  min={0}
                  max={g.maxScore}
                  value={g.score}
                  onChange={(e) => updateGeneralCriterionScore(idx, Number(e.target.value) || 0)}
                  className="w-9 bg-transparent text-center font-bold text-[#141414] focus:outline-none"
                />
                <span className="text-[#707070] text-[10px]">/ {g.maxScore}</span>
              </div>
            </div>
          ))}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <div>
            <label className="block font-bold text-[#141414] mb-1">الراتب المتوقع (⃁)</label>
            <input
              type="number"
              min={0}
              value={evalDraft.expectedSalarySar ?? ''}
              onChange={(e) =>
                setEvalDraft((p) => ({
                  ...p,
                  expectedSalarySar: e.target.value ? Number(e.target.value) : undefined,
                }))
              }
              placeholder="مثال: 7500"
              className="w-full h-9 rounded-[12px] bg-[#f0f0f0] px-2.5 font-mono text-[#141414]"
            />
          </div>
          <div>
            <label className="block font-bold text-[#141414] mb-1">جاهزية المباشرة</label>
            <input
              type="text"
              value={evalDraft.noticePeriodDays ?? ''}
              onChange={(e) => setEvalDraft((p) => ({ ...p, noticePeriodDays: e.target.value }))}
              placeholder="فوري / شهر إنذار"
              className="w-full h-9 rounded-[12px] bg-[#f0f0f0] px-2.5 text-[#141414]"
            />
          </div>
          <div>
            <label className="block font-bold text-[#141414] mb-1">اللغة الإنجليزية</label>
            <select
              value={evalDraft.englishProficiency || 'جيد جداً'}
              onChange={(e) =>
                setEvalDraft((p) => ({ ...p, englishProficiency: e.target.value as any }))
              }
              className="w-full h-9 rounded-[12px] bg-[#f0f0f0] px-2 text-[#141414]"
            >
              <option value="ممتاز">ممتاز</option>
              <option value="جيد جداً">جيد جداً</option>
              <option value="متوسط">متوسط</option>
              <option value="مبتدئ">مبتدئ</option>
            </select>
          </div>
          <div>
            <label className="block font-bold text-[#141414] mb-1">اسم المُقيّم / اللجنة</label>
            <input
              type="text"
              value={evalDraft.evaluatorName}
              onChange={(e) => setEvalDraft((p) => ({ ...p, evaluatorName: e.target.value }))}
              className="w-full h-9 rounded-[12px] bg-[#f0f0f0] px-2.5 text-[#141414]"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <input
            type="text"
            value={evalDraft.strengthsNotes}
            onChange={(e) => setEvalDraft((p) => ({ ...p, strengthsNotes: e.target.value }))}
            placeholder="أبرز نقاط القوة والتميز لدى المرشح..."
            className="w-full h-9 rounded-[12px] bg-[#f0f0f0] px-3 text-[#141414]"
          />
          <input
            type="text"
            value={evalDraft.concernsNotes}
            onChange={(e) => setEvalDraft((p) => ({ ...p, concernsNotes: e.target.value }))}
            placeholder="ملاحظات اللجنة أو نقاط تحتاج متابعة..."
            className="w-full h-9 rounded-[12px] bg-[#f0f0f0] px-3 text-[#141414]"
          />
        </div>

        {/* Final Recommendation Pills */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#e0e0e0]">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="font-bold text-[#141414]">القرار والتوصية:</span>
            {(
              [
                { id: 'qualify_next_stage', label: 'تأهيل للمرحلة التالية ✓' },
                { id: 'hire_immediately', label: 'توصية بالتعيين الفوري' },
                { id: 'waitlist', label: 'قائمة احتياط' },
                { id: 'reject', label: 'استبعاد / اعتذار' },
              ] as Array<{ id: EvaluationFinalRecommendation; label: string }>
            ).map((rec) => {
              const active = evalDraft.recommendation === rec.id;
              return (
                <button
                  key={rec.id}
                  type="button"
                  onClick={() => setEvalDraft((p) => ({ ...p, recommendation: rec.id }))}
                  className={`px-3 py-1.5 rounded-full text-[11px] font-bold cursor-pointer border ${
                    active
                      ? 'bg-[#141414] text-[#ffffff] border-[#141414]'
                      : 'bg-[#f3f3f3] hover:bg-[#e0e0e0] text-[#141414] border-[#e0e0e0]'
                  }`}
                >
                  {rec.label}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handlePrintCandidateScorecard}
              className="inline-flex items-center gap-1 px-3.5 py-2 rounded-full bg-[#f3f3f3] hover:bg-[#e0e0e0] border border-[#e0e0e0] text-[#141414] font-bold cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>طباعة بطاقة التقييم</span>
            </button>
            <button
              type="button"
              onClick={handleSaveScorecard}
              className="inline-flex items-center gap-1.5 px-5 py-2 rounded-full bg-[#141414] hover:bg-[#262626] text-[#ffffff] font-bold cursor-pointer"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>حفظ التقييم واعتماد النتيجة ({evalDraft.overallScorePercent}%)</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <div
      className="fixed inset-0 bg-[#141414]/60 backdrop-blur-sm z-[2350] flex items-center justify-center p-3 sm:p-5"
      data-erp-modal-overlay="true"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`w-full ${
          splitCvAndEval ? 'max-w-6xl' : 'max-w-3xl'
        } max-h-[92vh] bg-[#ffffff] rounded-[24px] border border-[#e0e0e0] overflow-hidden flex flex-col`}
      >
        {/* Modal Header */}
        <div className="p-4 bg-[#141414] text-[#ffffff] flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <Eye className="w-4 h-4 shrink-0" />
            <div className="min-w-0">
              <h3 className="text-sm font-bold m-0 truncate">
                العين السحرية — {candidate.candidateName} ({candidate.jobTitle})
              </h3>
              <div className="text-[11px] text-[#adadad]">
                زمن القدوم: {candidate.exactArrivalTimeAr} • {stageNameAr}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setSplitCvAndEval((v) => !v)}
              className={`inline-flex items-center gap-1 px-3 py-1 rounded-full text-[11px] font-bold cursor-pointer border ${
                splitCvAndEval
                  ? 'bg-[#ffffff] text-[#141414] border-[#ffffff]'
                  : 'bg-[#262626] text-[#ffffff] border-[#262626]'
              }`}
              title="عرض السيرة الذاتية وملف تقييم الأسئلة جنباً إلى جنب أثناء المقابلة"
            >
              <Columns className="w-3.5 h-3.5" />
              <span>{splitCvAndEval ? 'إغلاق العرض المنقسم' : 'عرض منقسم (CV + تقييم)'}</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              className="w-7 h-7 rounded-full bg-[#262626] flex items-center justify-center text-[#ffffff] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Navigation Tabs (when not in Split View) */}
        {!splitCvAndEval && (
          <div className="px-4 py-2.5 bg-[#f3f3f3] border-b border-[#e0e0e0] flex items-center gap-2 flex-wrap shrink-0">
            <button
              type="button"
              onClick={() => setActiveTab('cv')}
              className={`inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full text-xs font-bold cursor-pointer border ${
                activeTab === 'cv'
                  ? 'bg-[#141414] text-[#ffffff] border-[#141414]'
                  : 'bg-[#ffffff] text-[#141414] border-[#e0e0e0]'
              }`}
            >
              <FileText className="w-3.5 h-3.5" />
              <span>السيرة الذاتية (CV)</span>
              {candidate.cvFileName && (
                <span className="px-1.5 py-0.2 rounded-full bg-[#262626] text-[#ffffff] text-[10px]">
                  مرفق
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('evaluation')}
              className={`inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full text-xs font-bold cursor-pointer border ${
                activeTab === 'evaluation'
                  ? 'bg-[#141414] text-[#ffffff] border-[#141414]'
                  : 'bg-[#ffffff] text-[#141414] border-[#e0e0e0]'
              }`}
            >
              <ClipboardCheck className="w-3.5 h-3.5" />
              <span>ملف تقييم المقابلة والأسئلة</span>
              {candidate.evaluationScore !== undefined && (
                <span className="px-1.5 py-0.2 rounded-full bg-[#262626] text-[#ffffff] text-[10px] font-mono">
                  {candidate.evaluationScore}%
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('message')}
              className={`inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full text-xs font-bold cursor-pointer border ${
                activeTab === 'message'
                  ? 'bg-[#141414] text-[#ffffff] border-[#141414]'
                  : 'bg-[#ffffff] text-[#141414] border-[#e0e0e0]'
              }`}
            >
              <MessageSquare className="w-3.5 h-3.5" />
              <span>
                {getCandidateMessageKindLabelAr(
                  waPreview.resolvedMessageKind,
                  candidate.qualificationStatus
                )}
              </span>
            </button>
          </div>
        )}

        {/* Modal Body */}
        <div className="p-5 overflow-y-auto flex-1">
          {splitCvAndEval ? (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              <div className="lg:col-span-5">{renderCvViewerPane()}</div>
              <div className="lg:col-span-7">{renderEvaluationPane()}</div>
            </div>
          ) : activeTab === 'cv' ? (
            renderCvViewerPane()
          ) : activeTab === 'evaluation' ? (
            renderEvaluationPane()
          ) : (
            <div className="space-y-4 text-xs">
              {/* Smart Message Mode Selector */}
              <div className="p-3.5 rounded-[16px] bg-[#f3f3f3] border border-[#e0e0e0] space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold text-[#141414]">نوع الرسالة المجهزة للمرشح:</span>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {(
                      [
                        { id: 'auto', label: 'تلقائي حسب الحالة' },
                        { id: 'invite', label: 'موعد المعاينة' },
                        { id: 'qualified', label: 'تهنئة بالتأهل' },
                        { id: 'rejected', label: 'شكر واعتذار راقٍ' },
                      ] as Array<{ id: CandidateMessageIntent; label: string }>
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setMessageIntentOverride(opt.id)}
                        className={`px-3 py-1 rounded-full text-[11px] font-bold border cursor-pointer ${
                          messageIntentOverride === opt.id
                            ? 'bg-[#141414] text-[#ffffff] border-[#141414]'
                            : 'bg-[#ffffff] text-[#141414] border-[#e0e0e0]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                {candidate.qualificationStatus === 'waitlist' &&
                  waPreview.resolvedMessageKind === 'qualified' && (
                    <div className="p-2.5 rounded-[12px] bg-[#ffffff] border border-[#141414] text-[11px] font-bold text-[#141414]">
                      تنبيه داخلي مطمئن: هذا المرشح مسجل داخلياً كـ (احتياط)، وتُرسل له رسالة تهنئة بالتأهل تماماً كالمتأهلين دون أي ذكر لكلمة احتياط.
                    </div>
                  )}

                {waPreview.resolvedMessageKind === 'invite' && (
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-[#e0e0e0]">
                    <div>
                      <span className="text-[#707070] block">زمن القدوم للمعاينة بالضبط:</span>
                      <strong className="text-sm text-[#141414]">
                        {candidate.exactArrivalTimeAr}
                      </strong>
                    </div>
                    <div>
                      <span className="text-[#707070] block">فترة المعاينة المجدولة:</span>
                      <strong className="text-[#141414]">
                        {candidate.startTimeAr} ← {candidate.endTimeAr} (
                        {candidate.slotDurationMinutes} د)
                      </strong>
                    </div>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="font-bold text-[#141414]">نص رسالة الواتساب الجاهزة:</span>
                    <button
                      type="button"
                      onClick={() => {
                        if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
                          void navigator.clipboard.writeText(waPreview.messageText);
                        }
                        onNotify({
                          type: 'success',
                          title: 'تم نسخ نص الرسالة',
                          message: `تم نسخ رسالة (${candidate.candidateName}) إلى الحافظة.`,
                        });
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#f3f3f3] hover:bg-[#e0e0e0] text-[#141414] font-bold cursor-pointer"
                    >
                      <Copy className="w-3 h-3" />
                      <span>نسخ النص</span>
                    </button>
                  </div>
                  <pre className="whitespace-pre-wrap font-sans bg-[#f3f3f3] border border-[#e0e0e0] rounded-[16px] p-3.5 text-xs leading-relaxed text-[#141414] max-h-64 overflow-y-auto m-0">
                    {waPreview.messageText}
                  </pre>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="font-bold text-[#141414]">معاينة البريد الرسمي (HR@kas.sa):</span>
                    <span className="text-[10px] text-[#707070] font-mono">
                      {candidate.email || 'بدون بريد'}
                    </span>
                  </div>
                  <div className="bg-[#f3f3f3] border border-[#e0e0e0] rounded-[16px] p-3.5 space-y-2 max-h-64 overflow-y-auto">
                    <div className="font-bold text-[#141414] border-b border-[#e0e0e0] pb-1.5">
                      الموضوع: {emailPreview.subjectAr}
                    </div>
                    <pre className="whitespace-pre-wrap font-sans text-xs leading-relaxed text-[#141414] m-0">
                      {emailPreview.effectiveLanguage === 'en'
                        ? emailPreview.bodyEn
                        : emailPreview.effectiveLanguage === 'ar'
                          ? emailPreview.bodyAr
                          : `${emailPreview.bodyAr}\n\n—\n\n${emailPreview.bodyEn}`}
                    </pre>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap justify-end gap-2 pt-2 border-t border-[#e0e0e0]">
                <button
                  type="button"
                  onClick={() => onSendWhatsApp(candidate, messageIntentOverride)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#f3f3f3] hover:bg-[#e0e0e0] border border-[#141414] text-[#141414] font-bold cursor-pointer"
                >
                  <MessageSquare className="w-3.5 h-3.5" />
                  <span>إرسال واتساب</span>
                </button>
                <button
                  type="button"
                  onClick={() => onSendEmail(candidate, messageIntentOverride)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#f3f3f3] hover:bg-[#e0e0e0] border border-[#141414] text-[#141414] font-bold cursor-pointer"
                >
                  <Mail className="w-3.5 h-3.5" />
                  <span>إرسال بريد</span>
                </button>
                <button
                  type="button"
                  onClick={() => onSendBoth(candidate, messageIntentOverride)}
                  className="inline-flex items-center gap-1.5 px-5 py-2 rounded-full bg-[#141414] hover:bg-[#262626] text-[#ffffff] font-bold cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>إرسال بالاثنين (واتس + بريد)</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

// ============================================================================
// 2. Bulk CV Upload & Smart Candidate Matcher Modal
// ============================================================================

export interface HrBulkCvMatcherModalProps {
  candidates: HrInterviewCandidateRow[];
  onClose: () => void;
  onConfirmBindings: (bindings: Array<{ candidateId: string; cvItem: MatchedCvUploadItem }>) => void;
}

export const HrBulkCvMatcherModal: React.FC<HrBulkCvMatcherModalProps> = ({
  candidates,
  onClose,
  onConfirmBindings,
}) => {
  const [matchedItems, setMatchedItems] = useState<MatchedCvUploadItem[]>([]);
  const [isMatching, setIsMatching] = useState<boolean>(false);
  const cvFilesInputRef = useRef<HTMLInputElement | null>(null);

  const handleFilesSelected = async (filesList: FileList | null) => {
    if (!filesList || filesList.length === 0) return;
    setIsMatching(true);
    try {
      const files = Array.from(filesList);
      const res = await parseAndMatchUploadedCvs(files, candidates);
      setMatchedItems((prev) => [...prev, ...res]);
    } finally {
      setIsMatching(false);
    }
  };

  const handleReassignCandidate = (cvStorageId: string, newCandId: string) => {
    const targetCand = candidates.find((c) => c.id === newCandId);
    setMatchedItems((prev) =>
      prev.map((item) =>
        item.cvStorageId === cvStorageId
          ? {
              ...item,
              matchedCandidateId: newCandId || null,
              matchedCandidateName: targetCand?.candidateName,
              confidence: newCandId ? 100 : 0,
              matchReasonAr: newCandId ? 'تم الربط والتأكيد يدوياً' : 'غير مربوط',
            }
          : item
      )
    );
  };

  const boundCount = matchedItems.filter((i) => Boolean(i.matchedCandidateId)).length;

  return (
    <div
      className="fixed inset-0 bg-[#141414]/60 backdrop-blur-sm z-[2350] flex items-center justify-center p-4"
      data-erp-modal-overlay="true"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-3xl max-h-[90vh] bg-[#ffffff] rounded-[24px] border border-[#e0e0e0] overflow-hidden flex flex-col">
        <div className="p-4 bg-[#141414] text-[#ffffff] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <FolderUp className="w-4 h-4" />
            <h3 className="text-sm font-bold m-0">
              رفع ومطابقة السير الذاتية (CVs) تلقائياً مع قائمة المرشحين
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-7 h-7 rounded-full bg-[#262626] flex items-center justify-center text-[#ffffff] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 overflow-y-auto flex-1 text-xs">
          <input
            ref={cvFilesInputRef}
            type="file"
            multiple
            accept=".pdf,.docx,.doc,.png,.jpg,.jpeg,.webp,.txt"
            onChange={(e) => {
              void handleFilesSelected(e.target.files);
              e.target.value = '';
            }}
            className="hidden"
          />

          <div
            onClick={() => cvFilesInputRef.current?.click()}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              void handleFilesSelected(e.dataTransfer.files);
            }}
            className="border-2 border-dashed border-[#e0e0e0] hover:border-[#141414] rounded-[20px] p-6 text-center space-y-2 cursor-pointer bg-[#f3f3f3]/50 transition-colors"
          >
            <Upload className="w-7 h-7 text-[#141414] mx-auto" />
            <div className="font-bold text-sm text-[#141414]">
              {isMatching
                ? 'جاري قراءة السير الذاتية ومطابقتها مع الأسماء وأرقام الجوال...'
                : 'اسحب وأفلت جميع ملفات الـ CV هنا أو اضغط لاختيار عدة ملفات دفعة واحدة'}
            </div>
            <div className="text-[11px] text-[#707070]">
              يطابق النظام تلقائياً كل سيرة ذاتية مع المرشح المقابل لها بالاسم (عربي/إنجليزي)، رقم الجوال، البريد، أو الهوية
            </div>
          </div>

          {matchedItems.length > 0 && (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="font-bold text-[#141414]">
                  نتائج المطابقة ({boundCount} متطابق من أصل {matchedItems.length} ملف مرفوع)
                </span>
              </div>

              <div className="border border-[#e0e0e0] rounded-[18px] overflow-hidden">
                <table className="w-full text-right text-xs">
                  <thead className="bg-[#f3f3f3] text-[#707070] font-bold border-b border-[#e0e0e0]">
                    <tr>
                      <th className="p-3">ملف السيرة الذاتية</th>
                      <th className="p-3">سبب ونسبة التطابق</th>
                      <th className="p-3">المرشح المربوط من القائمة</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#e0e0e0]">
                    {matchedItems.map((item) => (
                      <tr key={item.cvStorageId}>
                        <td className="p-3 font-bold text-[#141414]">{item.fileName}</td>
                        <td className="p-3">
                          <span
                            className={`inline-block px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                              item.matchedCandidateId
                                ? 'bg-[#141414] text-[#ffffff]'
                                : 'bg-[#f3f3f3] text-[#707070] border border-[#e0e0e0]'
                            }`}
                          >
                            {item.matchedCandidateId ? `${item.confidence}% — ` : ''}
                            {item.matchReasonAr}
                          </span>
                        </td>
                        <td className="p-3">
                          <select
                            value={item.matchedCandidateId || ''}
                            onChange={(e) =>
                              handleReassignCandidate(item.cvStorageId, e.target.value)
                            }
                            className="w-full h-9 rounded-[12px] bg-[#f0f0f0] px-2.5 font-bold text-[#141414]"
                          >
                            <option value="">— اختر المرشح يدوياً —</option>
                            {candidates.map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.orderIndex}. {c.candidateName} ({c.jobTitle})
                              </option>
                            ))}
                          </select>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        <div className="p-4 border-t border-[#e0e0e0] flex items-center justify-end gap-2 bg-[#f3f3f3]">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-full bg-[#ffffff] border border-[#e0e0e0] text-[#141414] text-xs font-bold cursor-pointer"
          >
            إلغاء
          </button>
          <button
            type="button"
            disabled={boundCount === 0}
            onClick={() => {
              const valid = matchedItems
                .filter((i) => Boolean(i.matchedCandidateId))
                .map((i) => ({ candidateId: i.matchedCandidateId as string, cvItem: i }));
              onConfirmBindings(valid);
            }}
            className="inline-flex items-center gap-1.5 px-5 py-2 rounded-full bg-[#141414] text-[#ffffff] text-xs font-bold cursor-pointer disabled:opacity-40"
          >
            <UserCheck className="w-3.5 h-3.5" />
            <span>اعتماد ربط ({boundCount}) سيرة ذاتية بالمرشحين</span>
          </button>
        </div>
      </div>
    </div>
  );
};

// ============================================================================
// 3. Question Bank & Document Question Extractor Studio Modal
// ============================================================================

export interface HrQuestionBankDocumentModalProps {
  initialTypeCode?: InterviewEvaluationTypeCode;
  templates: InterviewEvaluationTemplate[];
  onClose: () => void;
  onSaveTemplate: (updated: InterviewEvaluationTemplate) => void;
}

export const HrQuestionBankDocumentModal: React.FC<HrQuestionBankDocumentModalProps> = ({
  initialTypeCode = 'GENERAL_HR',
  templates,
  onClose,
  onSaveTemplate,
}) => {
  const [selectedType, setSelectedType] = useState<InterviewEvaluationTypeCode>(initialTypeCode);
  const activeTpl = useMemo(
    () => templates.find((t) => t.typeCode === selectedType) || templates[0],
    [templates, selectedType]
  );

  const [titleDraft, setTitleDraft] = useState<string>(activeTpl.titleAr);
  const [questionsDraft, setQuestionsDraft] = useState(activeTpl.questions);
  const [weightDraft, setWeightDraft] = useState<number>(activeTpl.questionsWeightPercent);
  const [sourceDocName, setSourceDocName] = useState<string | undefined>(
    activeTpl.sourceDocumentName
  );
  const [importMode, setImportMode] = useState<'replace' | 'append'>('replace');
  const [rawPasteQuestions, setRawPasteQuestions] = useState<string>('');
  const docFileRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setTitleDraft(activeTpl.titleAr);
    setQuestionsDraft(activeTpl.questions);
    setWeightDraft(activeTpl.questionsWeightPercent);
    setSourceDocName(activeTpl.sourceDocumentName);
  }, [activeTpl]);

  const handleUploadQuestionDoc = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const { fileName, questions } = await extractQuestionsFromDocumentFile(file);
    if (questions.length > 0) {
      setSourceDocName(fileName);
      setQuestionsDraft((prev) => (importMode === 'append' ? [...prev, ...questions] : questions));
    }
  };

  const handleExtractFromPastedText = () => {
    if (!rawPasteQuestions.trim()) return;
    const extracted = extractQuestionsFromRawText(rawPasteQuestions, 'أسئلة مضافة');
    if (extracted.length > 0) {
      setQuestionsDraft((prev) => (importMode === 'append' ? [...prev, ...extracted] : extracted));
      setRawPasteQuestions('');
    }
  };

  return (
    <div
      className="fixed inset-0 bg-[#141414]/60 backdrop-blur-sm z-[2400] flex items-center justify-center p-4"
      data-erp-modal-overlay="true"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-3xl max-h-[90vh] bg-[#ffffff] rounded-[24px] border border-[#e0e0e0] overflow-hidden flex flex-col">
        <div className="p-4 bg-[#141414] text-[#ffffff] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ClipboardCheck className="w-4 h-4" />
            <h3 className="text-sm font-bold m-0">
              قوالب التقييم واستخراج الأسئلة من المستندات حسب نوع المعاينة
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-7 h-7 rounded-full bg-[#262626] flex items-center justify-center text-[#ffffff] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 overflow-y-auto flex-1 text-xs">
          {/* Type Pills */}
          <div className="flex flex-wrap gap-1.5">
            {INTERVIEW_TYPE_PRESETS.map((p) => (
              <button
                key={p.code}
                type="button"
                onClick={() => setSelectedType(p.code)}
                className={`px-3 py-1.5 rounded-full text-[11px] font-bold border cursor-pointer ${
                  selectedType === p.code
                    ? 'bg-[#141414] text-[#ffffff] border-[#141414]'
                    : 'bg-[#f3f3f3] text-[#141414] border-[#e0e0e0]'
                }`}
              >
                {p.labelAr}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label className="block font-bold mb-1">مسمى قالب التقييم</label>
              <input
                type="text"
                value={titleDraft}
                onChange={(e) => setTitleDraft(e.target.value)}
                className="w-full h-9 rounded-[12px] bg-[#f0f0f0] px-3 font-bold text-[#141414]"
              />
            </div>
            <div>
              <label className="block font-bold mb-1">
                وزن الأسئلة ({weightDraft}%) مقابل السمات ({100 - weightDraft}%)
              </label>
              <input
                type="number"
                min={20}
                max={90}
                value={weightDraft}
                onChange={(e) =>
                  setWeightDraft(Math.max(20, Math.min(90, Number(e.target.value) || 60)))
                }
                className="w-full h-9 rounded-[12px] bg-[#f0f0f0] px-3 font-mono font-bold text-[#141414]"
              />
            </div>
          </div>

          {/* Upload Document to Extract Questions */}
          <div className="bg-[#f3f3f3] border border-[#e0e0e0] rounded-[18px] p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-bold text-[#141414]">
                رفع مستند الأسئلة (Word .docx / PDF / Excel / TXT) واستخراجها تلقائياً:
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setImportMode('replace')}
                  className={`px-2.5 py-1 rounded-full text-[10px] font-bold cursor-pointer border ${
                    importMode === 'replace'
                      ? 'bg-[#141414] text-[#ffffff] border-[#141414]'
                      : 'bg-[#ffffff] text-[#141414] border-[#e0e0e0]'
                  }`}
                >
                  استبدال الأسئلة الحالية
                </button>
                <button
                  type="button"
                  onClick={() => setImportMode('append')}
                  className={`px-2.5 py-1 rounded-full text-[10px] font-bold cursor-pointer border ${
                    importMode === 'append'
                      ? 'bg-[#141414] text-[#ffffff] border-[#141414]'
                      : 'bg-[#ffffff] text-[#141414] border-[#e0e0e0]'
                  }`}
                >
                  إضافة إلى الأسئلة الحالية
                </button>
              </div>
            </div>

            <input
              ref={docFileRef}
              type="file"
              accept=".docx,.pdf,.xlsx,.xls,.csv,.txt"
              onChange={handleUploadQuestionDoc}
              className="hidden"
            />

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => docFileRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#141414] text-[#ffffff] font-bold cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>اختيار ملف الأسئلة واستخراجها فوراً</span>
              </button>
              {sourceDocName && (
                <span className="text-[11px] text-[#707070]">
                  آخر مستند مستخرج: <strong className="text-[#141414]">{sourceDocName}</strong>
                </span>
              )}
            </div>

            <div className="flex items-center gap-2">
              <input
                type="text"
                value={rawPasteQuestions}
                onChange={(e) => setRawPasteQuestions(e.target.value)}
                placeholder="أو الصق عدة أسئلة هنا ثم اضغط استخراج..."
                className="flex-1 h-9 rounded-full bg-[#ffffff] border border-[#e0e0e0] px-3.5 text-[#141414]"
              />
              <button
                type="button"
                onClick={handleExtractFromPastedText}
                className="px-3.5 h-9 rounded-full bg-[#ffffff] border border-[#141414] text-[#141414] font-bold cursor-pointer"
              >
                استخراج النص
              </button>
            </div>
          </div>

          {/* Questions List Editor */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-bold text-[#141414]">
                قائمة الأسئلة المعتمدة لهذا النوع ({questionsDraft.length} سؤال)
              </span>
              <button
                type="button"
                onClick={() =>
                  setQuestionsDraft((prev) => [
                    ...prev,
                    {
                      id: `Q-MAN-${Date.now()}`,
                      questionText: '',
                      categoryLabel: 'سؤال إضافي',
                      maxScore: 10,
                    },
                  ])
                }
                className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-[#f3f3f3] border border-[#e0e0e0] text-[#141414] font-bold cursor-pointer"
              >
                <Plus className="w-3 h-3" />
                <span>+ سؤال جديد</span>
              </button>
            </div>

            <div className="space-y-2 max-h-64 overflow-y-auto">
              {questionsDraft.map((q, idx) => (
                <div
                  key={q.id}
                  className="bg-[#f3f3f3] border border-[#e0e0e0] rounded-[14px] p-2.5 space-y-1.5"
                >
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-bold text-[#707070] w-5 text-center">
                      {idx + 1}
                    </span>
                    <input
                      type="text"
                      value={q.categoryLabel || ''}
                      onChange={(e) =>
                        setQuestionsDraft((prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, categoryLabel: e.target.value } : item
                          )
                        )
                      }
                      placeholder="المحور"
                      title="المحور / التصنيف"
                      className="w-28 h-8 rounded-[10px] bg-[#ffffff] px-2 text-[11px] font-bold text-[#141414]"
                    />
                    <input
                      type="text"
                      value={q.questionText}
                      onChange={(e) =>
                        setQuestionsDraft((prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, questionText: e.target.value } : item
                          )
                        )
                      }
                      placeholder="اكتب نص السؤال العملي..."
                      className="flex-1 h-8 rounded-[10px] bg-[#ffffff] px-2.5 text-[#141414]"
                    />
                    <input
                      type="number"
                      min={1}
                      max={100}
                      value={q.maxScore}
                      onChange={(e) =>
                        setQuestionsDraft((prev) =>
                          prev.map((item, i) =>
                            i === idx
                              ? { ...item, maxScore: Math.max(1, Number(e.target.value) || 10) }
                              : item
                          )
                        )
                      }
                      title="الدرجة العظمى للسؤال"
                      className="w-14 h-8 rounded-[10px] bg-[#ffffff] text-center font-mono font-bold text-[#141414]"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setQuestionsDraft((prev) => prev.filter((_, i) => i !== idx))
                      }
                      className="p-1.5 text-[#707070] hover:text-[#141414] cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  {(q.expectedHint !== undefined || q.redFlagWarning !== undefined) && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pr-7">
                      <input
                        type="text"
                        value={q.expectedHint || ''}
                        onChange={(e) =>
                          setQuestionsDraft((prev) =>
                            prev.map((item, i) =>
                              i === idx ? { ...item, expectedHint: e.target.value } : item
                            )
                          )
                        }
                        placeholder="الإجابة النموذجية المتوقعة..."
                        className="h-7 rounded-[8px] bg-[#ffffff] px-2 text-[10px] text-[#141414]"
                      />
                      <input
                        type="text"
                        value={q.redFlagWarning || ''}
                        onChange={(e) =>
                          setQuestionsDraft((prev) =>
                            prev.map((item, i) =>
                              i === idx ? { ...item, redFlagWarning: e.target.value } : item
                            )
                          )
                        }
                        placeholder="علامة الخطر (Red Flag)..."
                        className="h-7 rounded-[8px] bg-[#ffffff] px-2 text-[10px] text-[#141414]"
                      />
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="p-4 border-t border-[#e0e0e0] bg-[#f3f3f3] flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-full bg-[#ffffff] border border-[#e0e0e0] text-[#141414] text-xs font-bold cursor-pointer"
          >
            إلغاء
          </button>
          <button
            type="button"
            onClick={() => {
              const validQuestions = questionsDraft.filter((q) => q.questionText.trim().length > 0);
              onSaveTemplate({
                ...activeTpl,
                titleAr: titleDraft.trim() || activeTpl.titleAr,
                sourceDocumentName: sourceDocName,
                questionsWeightPercent: weightDraft,
                questions: validQuestions,
                updatedAt: new Date().toISOString(),
              });
              onClose();
            }}
            className="px-5 py-2 rounded-full bg-[#141414] text-[#ffffff] text-xs font-bold cursor-pointer"
          >
            حفظ قالب أسئلة ({titleDraft})
          </button>
        </div>
      </div>
    </div>
  );
};
