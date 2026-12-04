import React, { useState } from 'react'
import axios from 'axios'
import { serverUrl } from '../App'
import Step1SetUp from '../components/Step1SetUp'
import Step2Interview from '../components/Step2Interview'
import Step3Report from '../components/Step3Report'

function InterviewPage() {
    const [step, setStep] = useState(1)
    const [interviewData, setInterviewData] = useState(null)

    const [idealAnswersLoading, setIdealAnswersLoading] = useState(false)
    const [idealAnswersError, setIdealAnswersError] = useState('')

    const handleFinish = async (report) => {
        // Preserve original interview ID
        const interviewId = interviewData?.interviewId

        const completeReport = {
            ...report,
            interviewId
        }

        // Open Step 3 immediately
        setInterviewData(completeReport)
        setStep(3)

        if (!interviewId) {
            setIdealAnswersError('Interview ID is missing')
            return
        }

        // Generate ideal answers
        setIdealAnswersLoading(true)
        setIdealAnswersError('')

        try {
            const response = await axios.post(
                `${serverUrl}/api/interview/generate-ideal-answer`,
                { interviewId },
                { withCredentials: true }
            )

            const generatedAnswers = response.data.idealAnswers || []

            setInterviewData(prev => ({
                ...prev,
                questionWiseScore: (prev.questionWiseScore || []).map(
                    (question, index) => {
                        const generated = generatedAnswers.find(
                            item => Number(item.questionIndex) === index
                        )

                        return {
                            ...question,
                            idealAnswer: generated?.idealAnswer?.trim() || ''
                        }
                    }
                )
            }))

        } catch (error) {
            console.error('Ideal Answer Error:', error)

            setIdealAnswersError(
                error.response?.data?.message ||
                'Unable to generate ideal answers. Please try again.'
            )
        } finally {
            setIdealAnswersLoading(false)
        }
    }

    return (
        <div className="min-h-screen bg-[#FAF9FF]">
            {step === 1 && (
                <Step1SetUp
                    onStart={data => {
                        setInterviewData(data)
                        setStep(2)
                    }}
                />
            )}

            {step === 2 && interviewData && (
                <Step2Interview
                    interviewData={interviewData}
                    onFinish={handleFinish}
                />
            )}

            {step === 3 && (
                <Step3Report
                    report={interviewData}
                    idealAnswersLoading={idealAnswersLoading}
                    idealAnswersError={idealAnswersError}
                />
            )}
        </div>
    )
}

export default InterviewPage
