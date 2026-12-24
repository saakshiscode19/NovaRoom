import { User } from "../models/user.model.js";
import { Meeting } from "../models/meeting.model.js";
import httpStatus from "http-status";
import bcrypt from "bcrypt";

import crypto from "crypto";
const login = async(req,res) => {

    const { username,password }=req.body;

    if(typeof username !== "string" || typeof password !== "string" || !username || !password){
        return res.status(400).json({message: "Please Provide"});
    }
    try {
        const user = await User.findOne({username});
        if(!user){
            return res.status(httpStatus.NOT_FOUND).json({message: "User not found"});
        }

        if(await bcrypt.compare(password, user.password)){
            let token = crypto.randomBytes(20).toString("hex");
            user.token = token;
            await user.save();
            return res.status(httpStatus.OK).json({ token: token});

        }
        return res.status(httpStatus.UNAUTHORIZED).json({message: "Wrong username or password"});
    }catch(e){
        return res.status(500).json({ message: `Something went wrong ${e}`});
    }
}


const register =  async(req, res) => {
    const { name, username, password } = req.body;

    if([name, username, password].some((value) => typeof value !== "string" || !value.trim())){
        return res.status(400).json({message: "Please enter your name, a username and a password"});
    }

    try{
        const existingUser = await User.findOne({ username }); 
        if(existingUser) {
            return res.status(httpStatus.CONFLICT).json({message: "User already exists"});
        }

        const hashedPassword = await bcrypt.hash(password, 10);

        const newUser = new User({
            name: name,
            username: username,
            password: hashedPassword
        });
        await newUser.save();

        res.status(httpStatus.CREATED).json({message: "User Registered"});

    }
    catch (e) {
        res.status(500).json({ message: `Something went wrong ${e}`})
    }
}

const findByToken = (token) =>
    typeof token === "string" && token ? User.findOne({ token }) : null;

const addToActivity = async (req, res) => {
    const { token, meeting_code } = req.body;
    try {
        const user = await findByToken(token);
        if(!user) return res.status(httpStatus.UNAUTHORIZED).json({message: "Please log in again"});
        if(typeof meeting_code !== "string" || !meeting_code.trim()){
            return res.status(400).json({message: "Enter a meeting code"});
        }
        await Meeting.create({ user_id: user.username, meetingCode: meeting_code.trim() });
        return res.status(httpStatus.CREATED).json({message: "Added to history"});
    } catch (e) {
        return res.status(500).json({ message: `Something went wrong ${e}` });
    }
}

const getAllActivity = async (req, res) => {
    try {
        const user = await findByToken(req.query.token);
        if(!user) return res.status(httpStatus.UNAUTHORIZED).json({message: "Please log in again"});
        return res.json(await Meeting.find({ user_id: user.username }).sort({ date: -1 }));
    } catch (e) {
        return res.status(500).json({ message: `Something went wrong ${e}` });
    }
}

export { login, register, addToActivity, getAllActivity }