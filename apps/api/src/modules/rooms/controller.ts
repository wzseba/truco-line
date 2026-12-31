import type { Request, Response } from 'express';
import { getAuthSession } from '../../middleware/auth.js';
import { JoinRoomRequestSchema } from './schemas.js';
import type { RoomService } from './service.js';

export class RoomController {
  private readonly roomService: RoomService;

  constructor(roomService: RoomService) {
    this.roomService = roomService;
  }

  createRoom = async (_req: Request, res: Response): Promise<void> => {
    const session = getAuthSession(res);
    const result = await this.roomService.createRoom(session.user.id);
    res.status(201).json(result);
  };

  joinRoom = async (req: Request, res: Response): Promise<void> => {
    const session = getAuthSession(res);
    const input = JoinRoomRequestSchema.parse(req.body);
    const result = await this.roomService.joinRoom(session.user.id, input.joinCode);
    res.status(200).json(result);
  };
}
