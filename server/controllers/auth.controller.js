import genToken from "../config/token.js"
import User from "../models/user.model.js"

const isProduction = process.env.NODE_ENV === "production";

const cookieOptions = {
    httpOnly: true,
    secure: isProduction,
    sameSite: isProduction ? "none" : "strict",
    path: "/",
    maxAge: 7 * 24 * 60 * 60 * 1000
}

export const googleAuth = async (req, res) => {
    try {
        const { name, email } = req.body
        if (!name || !email) {
            return res.status(400).json({
                message: "Name and email are required"
            })
        }
        let user = await User.findOne({ email })
        if (!user) {
            user = await User.create({
                name,
                email
            })
        }
        const token = await genToken(user._id)

        res.cookie("token", token, cookieOptions)

        return res.status(200).json(user)
    } catch (error) {
        return res.status(500).json({
            message: `Google auth error: ${error.message}`
        })
    }
}

export const logout = async (req, res) => {
    try {
        res.clearCookie("token", cookieOptions);
        console.log("LOGIN SUCCESS:", email)
        console.log("Cookie options:", cookieOptions)

        return res.status(200).json({
            message: "Logout successfully"
        })
    } catch (error) {
        return res.status(500).json({
            message: `Logout error: ${error.message}`
        })
    }
}

