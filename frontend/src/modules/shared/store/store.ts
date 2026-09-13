import { configureStore } from "@reduxjs/toolkit";
import { TypedUseSelectorHook, useDispatch, useSelector } from "react-redux";
import projectReducer from "@/modules/projects/store/projectSlice";
import conversationReducer from "@/modules/conversations/store/conversationSlice";
import uiReducer from "./uiSlice";

export const store = configureStore({
  reducer: {
    project: projectReducer,
    conversation: conversationReducer,
    ui: uiReducer,
  },
});

export type RootState = ReturnType<typeof store.getState>;
export type AppDispatch = typeof store.dispatch;

export const useAppDispatch = () => useDispatch<AppDispatch>();
export const useAppSelector: TypedUseSelectorHook<RootState> = useSelector;
