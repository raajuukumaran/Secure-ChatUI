declare module "chessboard-rn" {
  import { Component } from "react";
  import { ViewStyle } from "react-native";

  export interface ChessBoardProps {
    position?: string;
    onSquarePress?: (square: string) => void;
    boardWidth?: number;
    boardOrientation?: "white" | "black";
    customSquareStyles?: Record<string, ViewStyle>;
    customDarkSquareStyle?: ViewStyle;
    customLightSquareStyle?: ViewStyle;
    animationDuration?: number;
  }

  export class ChessBoard extends Component<ChessBoardProps> {}
}