import {
    Body,
    Controller,
    Delete,
    Get,
    HttpCode,
    Param,
    ParseUUIDPipe,
    Post,
    UseGuards,
} from '@nestjs/common';
import { MANAGER_ROLES, type PublicComment } from '@repo/types';
import { Roles } from '../admins/decorators/roles.decorator.js';
import { AdminGuard } from '../admins/guards/admin.guard.js';
import { CommentsService, type PublicCommentWithDates } from './comments.service.js';
import { AdminCommentDto } from './dto/comment.dto.js';

/** Store management: system and manager only. */
@Controller({ path: 'admin/comments', version: '1' })
@UseGuards(AdminGuard)
@Roles(...MANAGER_ROLES)
export class CommentsController {
    constructor(private readonly comments: CommentsService) { }

    @Get()
    findAll(): Promise<PublicCommentWithDates[]> {
        return this.comments.findAll();
    }

    @Post()
    @Roles(...MANAGER_ROLES)
    create(@Body() dto: AdminCommentDto): Promise<PublicComment<Date>> {
        return this.comments.createFake(dto);
    }

    @Post(':id/approve')
    @Roles(...MANAGER_ROLES)
    @HttpCode(200)
    approve(@Param('id', ParseUUIDPipe) id: string): Promise<PublicComment<Date>> {
        return this.comments.approve(id);
    }

    @Delete(':id')
    @Roles(...MANAGER_ROLES)
    @HttpCode(204)
    async remove(@Param('id', ParseUUIDPipe) id: string): Promise<void> {
        await this.comments.remove(id);
    }
}
