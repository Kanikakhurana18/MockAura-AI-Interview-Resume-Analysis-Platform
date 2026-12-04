
import React, { useState } from "react";
import { FaArrowLeft, FaCheck, FaGem, FaStar, FaShieldAlt } from "react-icons/fa";
import { useNavigate } from "react-router-dom";
import { motion } from "motion/react";
import axios from "axios";
import { serverUrl } from "../App";
import { useDispatch } from "react-redux";
import { setUserData } from "../redux/userSlice";

function Pricing() {
    const navigate = useNavigate();
    const dispatch = useDispatch();

    const [selectedPlan, setSelectedPlan] = useState("free");
    const [loadingPlan, setLoadingPlan] = useState(null);

    const plans = [
        {
            id: "free",
            name: "Free",
            price: "₹0",
            credits: 300,
            description: "Perfect for beginners starting their interview preparation.",
            features: [
                "300 AI Interview Credits",
                "Basic Performance Report",
                "Voice Interview Access",
                "Limited History Tracking"
            ],
            default: true
        },
        {
            id: "basic",
            name: "Starter Pack",
            price: "₹500",
            amount: 50000,
            credits: 900,
            description: "Great for focused practice and improving your skills.",
            features: [
                "900 AI Interview Credits",
                "Detailed AI Feedback",
                "Performance Analytics",
                "Full Interview History"
            ]
        },
        {
            id: "pro",
            name: "Pro Pack",
            price: "₹1,000",
            amount: 100000,
            credits: 1800,
            description: "The complete experience for serious job preparation.",
            features: [
                "1800 AI Interview Credits",
                "Advanced AI Feedback",
                "Skill Trend Analysis",
                "Priority AI Processing"
            ],
            badge: "Best Value"
        }
    ];

    const handlePayment = async (plan) => {
        if (plan.default) return;

        try {
            setLoadingPlan(plan.id);
            setSelectedPlan(plan.id);

            if (!window.Razorpay) {
                throw new Error("Razorpay SDK not loaded. Please refresh the page.");
            }

            const result = await axios.post(
                `${serverUrl}/api/payment/order`,
                {
                    planId: plan.id,
                    amount: plan.amount,
                    credits: plan.credits
                },
                { withCredentials: true }
            );

            const order = result.data.order || result.data;

            const options = {
                key: import.meta.env.VITE_RAZORPAY_KEY_ID,
                amount: order.amount,
                currency: order.currency || "INR",
                name: "MockAura AI",
                description: `${plan.name} - ${plan.credits} Credits`,
                order_id: order.id,

                handler: async function (response) {
                    try {
                        const verifyPayment = await axios.post(
                            `${serverUrl}/api/payment/verify`,
                            response,
                            { withCredentials: true }
                        );

                        dispatch(setUserData(verifyPayment.data.user));
                        alert("Payment Successful! Credits Added.");
                        navigate("/");
                    } catch (error) {
                        console.error(
                            "Payment Verification Error:",
                            error.response?.data || error.message
                        );

                        alert(
                            error.response?.data?.message ||
                            "Payment verification failed. Please contact support."
                        );
                    } finally {
                        setLoadingPlan(null);
                    }
                },

                modal: {
                    ondismiss: () => setLoadingPlan(null)
                },

                theme: {
                    color: "#7657E8"
                }
            };

            const rzp = new window.Razorpay(options);

            rzp.on("payment.failed", function (response) {
                console.log("Payment failed:", response.error);
                setLoadingPlan(null);
                alert("Payment failed. Please try again.");
            });

            rzp.open();

        } catch (error) {
            console.error(
                "Payment Error:",
                error.response?.data || error.message
            );

            alert(
                error.response?.data?.message ||
                error.message ||
                "Something went wrong."
            );

            setLoadingPlan(null);
        }
    };

    return (
        <div className="min-h-screen bg-[#FAF9FF] text-[#211B3A] relative overflow-hidden px-5 py-8 sm:px-8 sm:py-12">

            {/* Background glow - same as Home page */}
            <div className="absolute top-10 right-0 w-80 h-80 bg-[#DCD2FF] rounded-full blur-[120px] opacity-50 pointer-events-none" />
            <div className="absolute top-[450px] left-0 w-80 h-80 bg-[#E8DEFF] rounded-full blur-[120px] opacity-40 pointer-events-none" />

            <div className="max-w-6xl mx-auto relative z-10">

                {/* Header */}
                <div className="flex items-center justify-between mb-16">

                    <button
                        onClick={() => navigate("/")}
                        className="w-11 h-11 flex items-center justify-center rounded-xl bg-white border border-[#EAE5FF] text-[#7657E8] hover:bg-[#F0EBFF] hover:border-[#7657E8] transition shadow-sm"
                    >
                        <FaArrowLeft />
                    </button>

                    <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-xl bg-[#7657E8] text-white flex items-center justify-center shadow-md shadow-purple-200">
                            <FaGem />
                        </div>

                        <div>
                            <h2 className="font-bold text-lg text-[#211B3A] leading-tight">
                                MockAura AI
                            </h2>
                            <p className="text-[10px] text-[#89839D] tracking-wider">
                                PRACTICE SMARTER
                            </p>
                        </div>
                    </div>

                    <div className="w-11" />
                </div>

                {/* Heading */}
                <div className="text-center max-w-2xl mx-auto mb-16">

                    <span className="inline-flex items-center gap-2 bg-[#F0EBFF] text-[#7657E8] px-4 py-2 rounded-full text-sm font-semibold mb-6">
                        <FaStar />
                        Simple and Flexible Pricing
                    </span>

                    <h1 className="text-4xl sm:text-5xl font-bold tracking-tight text-[#211B3A]">
                        Choose Your
                        <span className="block text-[#7657E8] mt-2">
                            Preparation Plan
                        </span>
                    </h1>

                    <p className="text-[#77718D] mt-5 text-base sm:text-lg leading-relaxed">
                        Get the right tools, practice with AI and take one step
                        closer to your dream job.
                    </p>
                </div>

                {/* Pricing Cards */}
                <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-7 lg:gap-8 items-stretch">

                    {plans.map((plan, index) => {
                        const isSelected = selectedPlan === plan.id;

                        return (
                            <motion.div
                                key={plan.id}
                                initial={{ opacity: 0, y: 25 }}
                                animate={{ opacity: 1, y: 0 }}
                                transition={{
                                    duration: 0.45,
                                    delay: index * 0.12
                                }}
                                whileHover={{
                                    y: plan.default ? 0 : -8
                                }}
                                onClick={() => {
                                    if (!plan.default) {
                                        setSelectedPlan(plan.id);
                                    }
                                }}
                                className={`relative flex flex-col rounded-[28px] p-7 sm:p-8 border transition-all duration-300
                                    ${isSelected
                                        ? "border-[#7657E8] bg-white shadow-[0_20px_60px_rgba(118,87,232,0.15)]"
                                        : "border-[#EAE5FF] bg-white shadow-[0_8px_30px_rgba(99,91,255,0.05)] hover:shadow-[0_18px_45px_rgba(99,91,255,0.10)]"
                                    }
                                    ${plan.default ? "cursor-default" : "cursor-pointer"}
                                `}
                            >

                                {plan.badge && (
                                    <span className="absolute -top-3 right-7 bg-[#7657E8] text-white text-xs font-bold px-4 py-2 rounded-full shadow-lg shadow-purple-200">
                                        {plan.badge}
                                    </span>
                                )}

                                {/* Plan Icon */}
                                <div className="w-14 h-14 rounded-2xl bg-[#F0EBFF] flex items-center justify-center text-[#7657E8] text-xl mb-6">
                                    {plan.id === "free" ? <FaStar /> : <FaGem />}
                                </div>

                                {/* Plan Name */}
                                <h2 className="text-2xl font-bold text-[#211B3A]">
                                    {plan.name}
                                </h2>

                                <p className="text-[#89839D] text-sm mt-3 leading-relaxed min-h-[42px]">
                                    {plan.description}
                                </p>

                                {/* Price */}
                                <div className="mt-8 flex items-baseline gap-2">
                                    <span className="text-4xl font-bold text-[#211B3A]">
                                        {plan.price}
                                    </span>

                                    <span className="text-[#9993A9] text-sm">
                                        / one time
                                    </span>
                                </div>

                                {/* Credits */}
                                <div className="mt-7 bg-gradient-to-r from-[#F5F1FF] to-[#FAF8FF] border border-[#EAE5FF] rounded-2xl p-5">
                                    <p className="text-[#7657E8] font-bold text-2xl">
                                        {plan.credits}
                                    </p>

                                    <p className="text-[#211B3A] font-semibold text-sm mt-1">
                                        AI Interview Credits
                                    </p>

                                    <p className="text-[#9993A9] text-xs mt-2">
                                        Use credits for AI-powered interview practice
                                    </p>
                                </div>

                                {/* Features */}
                                <div className="mt-8 flex-1">
                                    <p className="text-xs font-bold text-[#89839D] uppercase tracking-wider mb-5">
                                        What's included
                                    </p>

                                    <div className="space-y-5">
                                        {plan.features.map((feature, featureIndex) => (
                                            <div
                                                key={featureIndex}
                                                className="flex items-start gap-3 text-[#625C77] text-sm"
                                            >
                                                <span className="w-5 h-5 shrink-0 rounded-full bg-[#F0EBFF] flex items-center justify-center mt-[-2px]">
                                                    <FaCheck className="text-[#7657E8] text-[10px]" />
                                                </span>

                                                <span className="leading-relaxed">
                                                    {feature}
                                                </span>
                                            </div>
                                        ))}
                                    </div>
                                </div>

                                {/* Button */}
                                <button
                                    disabled={plan.default || loadingPlan !== null}
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        handlePayment(plan);
                                    }}
                                    className={`w-full mt-10 py-4 rounded-xl font-semibold text-sm transition-all duration-300
                                        ${isSelected
                                            ? "bg-[#7657E8] text-white hover:bg-[#6546D6] shadow-lg shadow-purple-200"
                                            : "bg-[#F0EBFF] text-[#7657E8] hover:bg-[#E6DEFF]"
                                        }
                                        ${plan.default
                                            ? "opacity-70 cursor-not-allowed"
                                            : "cursor-pointer"
                                        }
                                        disabled:opacity-60 disabled:cursor-not-allowed
                                    `}
                                >
                                    {loadingPlan === plan.id
                                        ? "Processing..."
                                        : plan.default
                                            ? "Current Plan"
                                            : isSelected
                                                ? "Proceed to Pay"
                                                : "Choose Plan"
                                    }
                                </button>

                            </motion.div>
                        );
                    })}

                </div>

                {/* Secure Payment */}
                <div className="flex flex-col sm:flex-row items-center justify-center gap-3 mt-14 text-[#89839D] text-sm">
                    <FaShieldAlt className="text-[#7657E8] text-lg" />
                    <span>Secure payments powered by Razorpay.</span>
                </div>

                <p className="text-center text-xs text-[#AAA4B8] mt-5">
                    Prepare with purpose. Perform with confidence.
                </p>

            </div>
        </div>
    );
}

export default Pricing;
