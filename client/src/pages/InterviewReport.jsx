import React, { useEffect, useState } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import axios from 'axios'
import { serverUrl } from '../App'
import Step3Report from '../components/Step3Report'

function InterviewReport() {
    const { interviewId } = useParams()
    const navigate = useNavigate()
    const [report, setReport] = useState(null)
    const [loading, setLoading] = useState(true)
    const [idealAnswersLoading, setIdealAnswersLoading] = useState(false)
    const [idealAnswersError, setIdealAnswersError] = useState('')
    const [error, setError] = useState('')

    useEffect(() => {
        let cancelled = false

        const fetchReport = async () => {
            if (!interviewId) {
                setError('Interview ID is missing')
                setLoading(false)
                return
            }
            try {
                const result = await axios.get(
                    `${serverUrl}/api/interview/report/${interviewId}`,
                    { withCredentials: true }
                )

                if (cancelled) return

                const reportData = result.data

                const questions = (
                    reportData.questionWiseScore || []
                ).map(question => ({
                    ...question,
                    idealAnswer: question.idealAnswer || ''
                }))

                setReport({
                    ...reportData,
                    interviewId,
                    questionWiseScore: questions
                })

            } catch (err) {
                console.error('Interview report error:', err)

                if (!cancelled) {
                    setError(
                        err.response?.data?.message ||
                        'Failed to load interview report'
                    )
                }
                return
            } finally {
                if (!cancelled) {
                    setLoading(false)
                }
            }

            if (cancelled) return
            setIdealAnswersLoading(true)
            setIdealAnswersError('')

            try {
                const response = await axios.post(
                    `${serverUrl}/api/interview/generate-ideal-answer`,
                    { interviewId },
                    { withCredentials: true }
                )

                if (cancelled) return

                const generatedAnswers = response.data.idealAnswers || []

                setReport(prev => ({
                    ...prev,
                    questionWiseScore: (prev.questionWiseScore || []).map(
                        (question, index) => {
                            const generated = generatedAnswers.find(
                                item => Number(item.questionIndex) === index
                            )

                            return {
                                ...question,
                                idealAnswer:
                                    generated?.idealAnswer?.trim() ||
                                    question.idealAnswer ||
                                    ''
                            }
                        }
                    )
                }))

            } catch (err) {
                console.error('Ideal Answer Error:', err)

                if (!cancelled) {
                    setIdealAnswersError(
                        err.response?.data?.message ||
                        'Unable to generate ideal answers. Please try again.'
                    )
                }
            } finally {
                if (!cancelled) {
                    setIdealAnswersLoading(false)
                }
            }
        }

        fetchReport()

        return () => {
            cancelled = true
        }
    }, [interviewId])

    if (loading) {
        return (
            <div className="min-h-screen bg-[#FAF9FF] flex items-center justify-center">
                <div className="text-center">
                    <div className="w-10 h-10 border-4 border-[#EAE5FF] border-t-[#7657E8] rounded-full animate-spin mx-auto mb-4" />
                    <p className="text-[#51466F] font-medium">
                        Loading your interview report...
                    </p>
                </div>
            </div>
        )
    }

    if (error) {
        return (
            <div className="min-h-screen bg-[#FAF9FF] flex flex-col items-center justify-center gap-4 px-4">
                <div className="bg-white border border-[#EAE5FF] rounded-2xl p-8 text-center shadow-sm max-w-md w-full">
                    <p className="text-[#E65B75] font-medium mb-5">
                        {error}
                    </p>
                    <button
                        onClick={() => navigate('/history')}
                        className="px-5 py-3 bg-[#7657E8] hover:bg-[#6546D6] text-white rounded-xl font-semibold transition"
                    >
                        Back to History
                    </button>
                </div>
            </div>
        )
    }

    return (
        <Step3Report
            report={report}
            idealAnswersLoading={idealAnswersLoading}
            idealAnswersError={idealAnswersError}
        />
    )
}

export default InterviewReport
